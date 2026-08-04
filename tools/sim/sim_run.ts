/**
 * Mass user-journey simulator — drives the app's REAL db-layer code.
 * Each simulated user: onboarding → program generation → weeks of workouts
 * (sets, ratings, swaps, skips, discards, backfills, re-onboarding) with
 * invariant checks after every step. See README.md.
 */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { saveProfile, saveActiveProgramId } from './app/db/profile';
import {
  generateProgramForProfile, getNextSession, getProgramDays, getSessionForDay,
  maxExercisesForMinutes, parseInjuries, INJURY_MOVEMENT_SWAP, getLastWeightForVariation,
} from './app/db/program';
import {
  createSession, completeSession, pruneUndoneSets, discardSession,
  createExerciseInSession, saveExerciseRating, createPlannedSet, completeSet, insertExtraSet,
} from './app/db/workout';
import { getSuggestedSwaps, applySessionSwap, applyProgramSwap, calcSwapRepRange, MAX_SWAP_SUGGESTIONS } from './app/db/swap';
import { getSessionsInRange, getSessionDetail } from './app/db/history';
import { itemsForProfile, fitsOwnedItems, EQUIPMENT_CATALOG } from './app/db/equipmentCatalog';
import { variations, programs } from './app/db/schema';
import { eq } from 'drizzle-orm';

// ── deterministic RNG ──
function mulberry32(a: number) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
let rng = mulberry32(1);

// The coach's layoff detection calls Date.now(); point it at the sim clock.
const __realNow = Date.now.bind(Date);
let __simNow: number | null = null;
Date.now = () => __simNow ?? __realNow();
const pick = <T,>(a: T[]): T => a[Math.floor(rng() * a.length)];
const chance = (p: number) => rng() < p;

// ── failure log ──
const fails: Record<string, { count: number; samples: string[] }> = {};
function fail(type: string, msg: string) {
  const f = (fails[type] ??= { count: 0, samples: [] });
  f.count++;
  if (f.samples.length < 3) f.samples.push(msg.slice(0, 220));
}
const metrics: Record<string, number> = {};
const bump = (k: string, n = 1) => (metrics[k] = (metrics[k] ?? 0) + n);

function randomProfile() {
  const equipment = pick(['commercial_gym', 'commercial_gym', 'home_gym_basic', 'bodyweight']);
  let equipmentItems = '';
  if (chance(0.3)) {
    const ids = EQUIPMENT_CATALOG.map(i => i.id).filter(() => chance(0.4));
    if (ids.length === 0) ids.push(pick(EQUIPMENT_CATALOG).id);
    equipmentItems = ids.join(',');
  }
  const injuries = chance(0.25) ? ['shoulder', 'elbow', 'wrist', 'lower_back', 'hip', 'knee'].filter(() => chance(0.3)).join(',') : '';
  return {
    daysPerWeek: pick([2, 3, 3, 4, 4, 5, 6]),
    splitType: pick(['coach_decides', 'coach_decides', 'upper_lower', 'push_pull_legs', 'full_body']),
    goal: pick(['hypertrophy', 'hypertrophy', 'strength', 'fat_loss', 'general']),
    experience: pick(['beginner', 'intermediate', 'intermediate', 'advanced']),
    equipment, trainingDays: '1,3,5',
    sessionMinutes: pick([null, 30, 45, 60, 60, 75]) as number | null,
    equipmentItems, injuries,
    baselineSquat: chance(0.5) ? (chance(0.04) ? pick([2.5, 1000]) : 95 + Math.floor(rng() * 40) * 5) : null,
    baselineBench: chance(0.5) ? 65 + Math.floor(rng() * 30) * 5 : null,
    baselineDeadlift: chance(0.5) ? 135 + Math.floor(rng() * 40) * 5 : null,
  };
}

async function varEquip(id: string): Promise<string | null> {
  const r = await db.select({ e: variations.equipment }).from(variations).where(eq(variations.id, id));
  return r[0]?.e ?? null;
}

async function simulateUser(seed: number, weeks: number) {
  rng = mulberry32(seed);
  resetDb();
  const profile = randomProfile();
  const ctx = () => `seed=${seed} eq=${profile.equipment} items=[${profile.equipmentItems}] inj=[${profile.injuries}] min=${profile.sessionMinutes} split=${profile.splitType} goal=${profile.goal}`;

  await saveProfile(profile as any);
  let programId = await generateProgramForProfile(profile as any, null);
  await saveActiveProgramId(programId);

  const owned = itemsForProfile(profile.equipment, profile.equipmentItems);
  const injuries = parseInjuries(profile.injuries);
  const bannedMovements = new Set<string>();
  for (const inj of injuries) for (const mv of Object.keys(INJURY_MOVEMENT_SWAP[inj] ?? {})) bannedMovements.add(mv);

  const strength: Record<string, number> = {};
  const lastMax: Record<string, number> = {};
  // Anchor near real "now" — progression's layoff detection uses Date.now()
  const DAY = 86_400_000;
  const clockBase = Date.now() - (weeks + 2) * 7 * DAY;
  let clock = clockBase;
  let rotationClean = true;
  let expectedNextIdx: number | null = null;

  const days = await getProgramDays(programId);
  const expectedDays =
    (profile.splitType === 'push_pull_legs' && profile.daysPerWeek >= 4) ? 6
    : (profile.splitType === 'upper_lower' && profile.daysPerWeek === 5) ? 6
    : (profile.splitType === 'coach_decides' && profile.daysPerWeek >= 5) ? 6
    : profile.daysPerWeek;
  if (days.length !== expectedDays && days.length !== profile.daysPerWeek)
    fail('INV_DAY_COUNT', `${days.length} days for ${profile.daysPerWeek}/wk ${ctx()}`);

  for (let w = 0; w < weeks; w++) {
    for (let s = 0; s < profile.daysPerWeek; s++) {
      clock += (7 / profile.daysPerWeek) * DAY * (0.8 + rng() * 0.4);
      __simNow = clock;
      let plan;
      try { plan = await getNextSession(programId); }
      catch (e) { fail('EXC_getNextSession', `${e} ${ctx()}`); return; }
      if (!plan) { fail('INV_NULL_PLAN', ctx()); return; }
      if (plan.exercises.length === 0) { bump('empty_plans'); return; }

      // Must mirror the generator's arguments exactly. This was left on the old
      // single-argument signature and produced 58 phantom failures — the app was
      // correct and the checker was stale.
      const maxEx = maxExercisesForMinutes(profile.sessionMinutes, profile.goal, profile.age, profile.experience);
      if (plan.exercises.length > maxEx) fail('INV_SESSION_CAP', `${plan.exercises.length}>${maxEx} ${ctx()}`);
      const ids = plan.exercises.map(e => e.variationId);
      if (new Set(ids).size !== ids.length) fail('INV_DUP_EXERCISE', `${plan.exercises.map(e => e.name)} ${ctx()}`);
      for (const ex of plan.exercises) {
        if (ex.plannedReps < ex.repRangeMin || ex.plannedReps > ex.repRangeMax)
          fail('INV_REPS_RANGE', `${ex.name} target=${ex.plannedReps} range=${ex.repRangeMin}-${ex.repRangeMax} ${ctx()}`);
        if (!(ex.restSeconds > 0)) fail('INV_REST', `${ex.name} rest=${ex.restSeconds} ${ctx()}`);
        if (ex.plannedWeight < 0 || ex.plannedWeight > 2000) fail('INV_WEIGHT_ABSURD', `${ex.name} w=${ex.plannedWeight} ${ctx()}`);
        if (bannedMovements.has(ex.movementId)) fail('INV_INJURY_MOVEMENT', `${ex.name} mv=${ex.movementId} ${ctx()}`);
        const se = await varEquip(ex.variationId);
        if (!fitsOwnedItems(ex.name, se, owned)) fail('INV_EQUIPMENT', `${ex.name} equip=${se} ${ctx()}`);
        const lm = lastMax[ex.variationId];
        if (lm && lm > 0) {
          if (ex.plannedWeight > lm + 10.01) fail('INV_PROG_JUMP', `${ex.name} ${lm}->${ex.plannedWeight} ${ctx()}`);
          if (ex.plannedWeight > 0 && ex.plannedWeight < lm * 0.85 - 5) fail('INV_PROG_CRASH', `${ex.name} ${lm}->${ex.plannedWeight} ${ctx()}`);
        }
      }
      const dayIdx = days.findIndex(d => d.id === plan.programDayId);
      if (rotationClean && expectedNextIdx !== null && dayIdx !== expectedNextIdx)
        fail('INV_ROTATION', `expected day ${expectedNextIdx} got ${dayIdx} ${ctx()}`);

      const sid = await createSession(plan.sessionName, plan.programDayId, new Date(clock));
      const pendingMax: Record<string, number> = {};
      let anyDone = false;
      let hardSum = 0, hardN = 0;
      try {
        for (let ei = 0; ei < plan.exercises.length; ei++) {
          let ex = plan.exercises[ei];
          const exId = await createExerciseInSession(sid, ex.variationId, ei);
          const setIds: string[] = [];
          for (let si = 0; si < ex.plannedSets; si++) setIds.push(await createPlannedSet(exId, si, ex.plannedWeight, ex.plannedReps));

          if (ei === 0 && chance(0.1)) {
            const sugg = await getSuggestedSwaps(ex.movementId, ex.variationId, profile.equipment, profile.experience,
              profile.equipmentItems, profile.injuries, plan.exercises.map(x => x.variationId));
            if (sugg.length > MAX_SWAP_SUGGESTIONS) fail('INV_SWAP_COUNT', `${sugg.length} ${ctx()}`);
            if (sugg.some(g => g.variationId === ex.variationId)) fail('INV_SWAP_SELF', ctx());
            for (const g of sugg.slice(0, 5)) {
              const se = await varEquip(g.variationId);
              if (!fitsOwnedItems(g.name, se, owned)) fail('INV_SWAP_EQUIPMENT', `${g.name} ${ctx()}`);
              if (bannedMovements.has(g.movementId)) fail('INV_SWAP_INJURY', `${g.name} ${ctx()}`);
            }
            if (sugg.length > 0) {
              const target = sugg[0];
              const [nMin, nMax] = calcSwapRepRange(ex.isCompound, target.isCompound, ex.repRangeMin, ex.repRangeMax, profile.goal);
              const nw = await getLastWeightForVariation(target.variationId);
              await applySessionSwap(exId, ex.variationId, target.variationId, nMin, nw);
              if (chance(0.5)) await applyProgramSwap(plan.programDayId, ex.orderIndex, target.variationId, nMin, nMax);
              ex = { ...ex, variationId: target.variationId, name: target.name, plannedWeight: nw, plannedReps: nMin };
              bump('swaps');
            }
          }

          if (chance(0.05)) { bump('skipped_exercises'); continue; }

          strength[ex.variationId] ??= ex.plannedWeight > 0 ? ex.plannedWeight * (0.9 + rng() * 0.3) : (ex.isCompound ? 45 + rng() * 105 : 10 + rng() * 40);
          const st = strength[ex.variationId];
          let maxW = 0;
          for (const setId of setIds) {
            let wgt = ex.plannedWeight > 0 ? ex.plannedWeight : Math.max(5, Math.round(st * 0.8 / 5) * 5);
            if (chance(0.02)) wgt = 0;
            const hard = wgt > 0 ? wgt / st : 0.5;
            const reps = Math.max(1, Math.min(30, Math.round(ex.plannedReps - (hard > 1 ? (hard - 1) * 12 : -(1 - hard) * 3) + (rng() * 2 - 1))));
            await completeSet(setId, wgt, reps);
            anyDone = true; maxW = Math.max(maxW, wgt);
            hardSum += hard; hardN++;
          }
          if (chance(0.1)) { const extra = await insertExtraSet(exId, setIds.length, ex.plannedWeight, ex.plannedReps); await completeSet(extra, ex.plannedWeight, ex.plannedReps); }
          if (maxW > 0) pendingMax[ex.variationId] = Math.max(pendingMax[ex.variationId] ?? 0, maxW);
          const hardAvg = hardN ? hardSum / hardN : 0.5;
          const rating = (hardAvg < 0.7 ? 2 : hardAvg < 0.85 ? 3 : hardAvg < 1 ? 4 : 5) as 1 | 2 | 3 | 4 | 5;
          await saveExerciseRating(exId, rating, chance(0.1) ? 'felt tight' : '');
        }
      } catch (e) { fail('EXC_session', `${e} ${ctx()}`); }

      if (!anyDone || chance(0.03)) { await discardSession(sid); bump('discarded'); rotationClean = false; expectedNextIdx = dayIdx; continue; }
      await pruneUndoneSets(sid);
      await completeSession(sid, new Date(clock + 45 * 60_000 + rng() * 45 * 60_000));
      for (const [k, v] of Object.entries(pendingMax)) lastMax[k] = v;
      bump('sessions');
      expectedNextIdx = (dayIdx + 1) % days.length;
    }
    for (const k of Object.keys(strength)) strength[k] *= 1.015;

    try {
      const end = new Date(clock + DAY), start = new Date(clock - 8 * DAY);
      for (const s2 of await getSessionsInRange(start, end)) {
        const d = await getSessionDetail(s2.id);
        if (!d) { fail('INV_DETAIL_NULL', ctx()); continue; }
        const durMin = (Number(new Date(d.completedAt as any)) - Number(new Date(d.startedAt as any))) / 60000;
        if (durMin < 0 || durMin > 24 * 60) fail('INV_DURATION', `${Math.round(durMin)}min ${ctx()}`);
        for (const ex2 of d.exercises) for (const st2 of ex2.sets) {
          if (st2.actualWeight == null) fail('INV_GHOST_IN_HISTORY', `${ex2.variationName} ${ctx()}`);
        }
      }
    } catch (e) { fail('EXC_history', `${e} ${ctx()}`); }

    if (chance(0.1)) {
      try {
        const day = pick(days);
        const bplan = await getSessionForDay(day.id);
        if (bplan && bplan.exercises.length > 0) {
          const past = new Date(clockBase - 3 * DAY);
          const bsid = await createSession(bplan.sessionName + ' — backfill', bplan.programDayId, past);
          const exId = await createExerciseInSession(bsid, bplan.exercises[0].variationId, 0);
          const setId = await createPlannedSet(exId, 0, 50, 10);
          await completeSet(setId, 50, 10);
          await completeSession(bsid, new Date(past.getTime() + 50 * 60_000));
          bump('backfills');
        }
      } catch (e) { fail('EXC_backfill', `${e} ${ctx()}`); }
    }

    if (w === 1 && chance(0.08)) {
      try {
        const p2 = { ...profile, goal: pick(['hypertrophy', 'strength', 'fat_loss', 'general']), daysPerWeek: pick([2, 3, 4, 5]) };
        await saveProfile(p2 as any);
        const newId = await generateProgramForProfile(p2 as any, programId);
        await saveActiveProgramId(newId);
        const oldEnded = (await db.select().from(programs).where(eq(programs.id, programId)))[0]?.endedAt;
        if (!oldEnded) fail('INV_OLD_PROGRAM_OPEN', ctx());
        programId = newId;
        Object.assign(profile, p2);
        const nd = await getProgramDays(programId);
        days.length = 0; days.push(...nd);
        expectedNextIdx = null; rotationClean = true;
        bump('reonboards');
      } catch (e) { fail('EXC_reonboard', `${e} ${ctx()}`); }
    }
  }
}

const USERS = parseInt(process.env.USERS ?? '100', 10);
const WEEKS = parseInt(process.env.WEEKS ?? '4', 10);
const OFFSET = parseInt(process.env.OFFSET ?? '0', 10);

await seedLibrary(db);
takeSnapshot();

const t0 = Date.now();
for (let u = 0; u < USERS; u++) {
  try { await simulateUser(1000 + OFFSET + u, WEEKS); }
  catch (e) { fail('EXC_TOP', `seed=${1000 + OFFSET + u} ${e}`); }
}
console.log(JSON.stringify({ users: USERS, weeks: WEEKS, secs: +((__realNow() - t0) / 1000).toFixed(1), metrics, fails }, null, 1));

// Exit non-zero on any invariant failure. Previously this printed a report and
// exited 0, so a totally broken simulator still looked like a passing run.
const failCount = Object.values(fails as Record<string, any>).reduce((n: number, f: any) => n + (f.count ?? 0), 0);
if (failCount > 0) {
  console.log(`\n${failCount} invariant failure(s) — see the report above.`);
  process.exit(1);
}
console.log('\nPASS — no invariant failures across simulated user journeys.');
