/**
 * Coach ADAPTATION behavior suite — grades the coach's longitudinal decisions
 * (add weight / chase reps / hold / deload) against personal-training practice
 * for distinct trainee archetypes. Uses the app's real db-layer code.
 *
 * Capability model: each exercise has a true e1RM ("cap"). Achievable reps at
 * weight w follow inverse-Epley: reps = 30·(cap/w − 1). Users aim for the
 * coach's ghost target and occasionally push one extra rep when able.
 */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { saveProfile, saveActiveProgramId } from './app/db/profile';
import { generateProgramForProfile, getNextSession, getProgramDays } from './app/db/program';
import {
  createSession, completeSession, pruneUndoneSets,
  createExerciseInSession, saveExerciseRating, createPlannedSet, completeSet,
} from './app/db/workout';

function mulberry32(a: number) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
let rng = mulberry32(1);
const chance = (p: number) => rng() < p;

// The coach's layoff detection calls Date.now(); point it at the sim clock.
const __realNow = Date.now.bind(Date);
let __simNow: number | null = null;
Date.now = () => __simNow ?? __realNow();

interface Archetype {
  name: string;
  weeklyGrowth: number;              // true-strength growth per week
  rate: (honest: number) => number;  // rating bias
  experience?: string;               // profile experience (default intermediate)
  skipSessionP?: number;
  missWeeks?: number[];              // full weeks skipped (detraining)
  detrainPerMissedWeek?: number;     // capability multiplier per missed week
  painNoteOnFocal?: boolean;         // writes pain notes on the focal lift
}

const ARCHETYPES: Archetype[] = [
  { name: 'newbie',       weeklyGrowth: 1.030, rate: h => h, experience: 'beginner' },
  { name: 'steady',       weeklyGrowth: 1.008, rate: h => h },
  { name: 'plateaued',    weeklyGrowth: 1.000, rate: h => h },
  { name: 'sandbagger',   weeklyGrowth: 1.008, rate: h => Math.max(1, h - 2) },
  { name: 'overrater',    weeklyGrowth: 1.008, rate: () => 5 },
  { name: 'inconsistent', weeklyGrowth: 1.008, rate: h => h, skipSessionP: 0.3 },
  { name: 'detrainer',    weeklyGrowth: 1.010, rate: h => h, missWeeks: [5, 6], detrainPerMissedWeek: 0.96 },
  { name: 'painreporter', weeklyGrowth: 1.008, rate: h => h, painNoteOnFocal: true },
];

interface Agg {
  users: number;
  transitions: { weightUp: number; repsUp: number; hold: number; deload: number };
  finalGainPctSum: number;       // focal-lift planned-load gain week1→end
  overloadStreakMaxSum: number;  // consecutive sessions planned e1RM > cap·1.05
  deloadUsers: number;           // users who got ≥1 deload
  layoffJumps: number;           // post-layoff sessions where load did NOT come down
  layoffEased: number;           // post-layoff sessions where coach eased/held
  painProgressions: number;      // weight increases right after a pain note
  painHolds: number;             // holds/deloads right after a pain note
}
const agg: Record<string, Agg> = {};

async function runUser(arch: Archetype, seed: number, weeks: number) {
  rng = mulberry32(seed);
  resetDb();
  const profile = {
    daysPerWeek: 4, splitType: 'upper_lower', goal: 'hypertrophy',
    experience: arch.experience ?? 'intermediate', equipment: 'commercial_gym', trainingDays: '',
    sessionMinutes: null, equipmentItems: '', injuries: '',
    baselineSquat: 185, baselineBench: 135, baselineDeadlift: 225, barWeight: null,
  };
  await saveProfile(profile as any);
  const programId = await generateProgramForProfile(profile as any, null);
  await saveActiveProgramId(programId);
  const days = await getProgramDays(programId);

  const a = (agg[arch.name] ??= {
    users: 0, transitions: { weightUp: 0, repsUp: 0, hold: 0, deload: 0 },
    finalGainPctSum: 0, overloadStreakMaxSum: 0, deloadUsers: 0,
    layoffJumps: 0, layoffEased: 0, painProgressions: 0, painHolds: 0,
  });
  a.users++;

  const cap: Record<string, number> = {};              // true e1RM per variation
  const prevPlan: Record<string, { w: number; t: number }> = {};
  const lastPerformedW: Record<string, number> = {};
  let focalId: string | null = null;
  let focalFirstW: number | null = null;
  let focalLastW: number | null = null;
  let overloadStreak = 0, overloadStreakMax = 0;
  let gotDeload = false;
  let painNotedLast = false;
  let justCameBack = false;
  // Anchor near real "now" so layoff detection (which uses Date.now()) sees
  // realistic gaps — the block ends roughly at the present.
  const DAY = 86_400_000;
  let clock = Date.now() - (weeks + 1) * 7 * DAY;

  for (let w = 1; w <= weeks; w++) {
    if (arch.missWeeks?.includes(w)) {
      for (const k of Object.keys(cap)) cap[k] *= arch.detrainPerMissedWeek ?? 1;
      clock += 7 * DAY;
      justCameBack = true;
      continue;
    }
    for (let s = 0; s < profile.daysPerWeek; s++) {
      if (arch.skipSessionP && chance(arch.skipSessionP)) { clock += (7 / profile.daysPerWeek) * DAY; continue; }
      clock += (7 / profile.daysPerWeek) * DAY;
      __simNow = clock;
      const plan = await getNextSession(programId);
      if (!plan || plan.exercises.length === 0) return;

      const sid = await createSession(plan.sessionName, plan.programDayId, new Date(clock));
      for (let ei = 0; ei < plan.exercises.length; ei++) {
        const ex = plan.exercises[ei];
        const isFocal = focalId === null ? (ex.isCompound && (focalId = ex.variationId) !== null) : ex.variationId === focalId;

        // init capability: user can just hit the top of the range at start weight
        if (cap[ex.variationId] == null) {
          const startW = ex.plannedWeight > 0 ? ex.plannedWeight : 40;
          cap[ex.variationId] = startW * (1 + ex.repRangeMax / 30);
        }
        const c = cap[ex.variationId];
        const wgt = ex.plannedWeight > 0 ? ex.plannedWeight : Math.max(5, Math.round(c / (1 + ex.plannedReps / 30) / 5) * 5);

        // ── classify the coach's decision vs previous plan ──
        const prev = prevPlan[ex.variationId];
        if (prev) {
          if (ex.plannedWeight > prev.w) {
            a.transitions.weightUp++;
            if (isFocal && painNotedLast) a.painProgressions++;
          } else if (ex.plannedWeight < prev.w) {
            a.transitions.deload++; gotDeload = true;
            if (isFocal && painNotedLast) a.painHolds++;
          } else if (ex.plannedReps > prev.t) {
            a.transitions.repsUp++;
            if (isFocal && painNotedLast) a.painProgressions++;
          } else {
            a.transitions.hold++;
            if (isFocal && painNotedLast) a.painHolds++;
          }
          // layoff response on the first session back
          if (justCameBack && lastPerformedW[ex.variationId] != null) {
            if (ex.plannedWeight >= lastPerformedW[ex.variationId] && ex.plannedWeight > 0) a.layoffJumps++;
            else a.layoffEased++;
          }
        }
        prevPlan[ex.variationId] = { w: ex.plannedWeight, t: ex.plannedReps };
        if (isFocal) { focalFirstW ??= wgt; focalLastW = wgt; }

        // overload tracking (focal only)
        if (isFocal && wgt > 0) {
          const plannedE1 = wgt * (1 + ex.plannedReps / 30);
          if (plannedE1 > c * 1.05) { overloadStreak++; overloadStreakMax = Math.max(overloadStreakMax, overloadStreak); }
          else overloadStreak = 0;
        }

        // ── perform the sets ──
        const exId = await createExerciseInSession(sid, ex.variationId, ei);
        let worstEffort = 0;
        for (let si = 0; si < ex.plannedSets; si++) {
          const setId = await createPlannedSet(exId, si, ex.plannedWeight, ex.plannedReps);
          const fatigue = si; // ~1 rep lost per prior set
          const possible = Math.max(1, Math.floor(30 * (c / wgt - 1)) - fatigue);
          let reps = Math.min(ex.plannedReps, possible);
          if (reps === ex.plannedReps && possible > reps && chance(0.25)) reps++; // eager extra rep
          await completeSet(setId, wgt, reps);
          const effort = (wgt * (1 + reps / 30)) / c; // fraction of e1RM expressed
          worstEffort = Math.max(worstEffort, effort);
        }
        const honest = worstEffort >= 0.97 ? 5 : worstEffort >= 0.9 ? 4 : worstEffort >= 0.8 ? 3 : 2;
        const note = (arch.painNoteOnFocal && isFocal && chance(0.6)) ? 'sharp pain in shoulder on set 2' : '';
        await saveExerciseRating(exId, arch.rate(honest) as 1|2|3|4|5, note);
        if (isFocal) { painNotedLast = note.length > 0; lastPerformedW[ex.variationId] = wgt; }
      }
      await pruneUndoneSets(sid);
      await completeSession(sid, new Date(clock + 60 * 60_000));
      justCameBack = false;
    }
    for (const k of Object.keys(cap)) cap[k] *= arch.weeklyGrowth;
  }

  if (focalFirstW && focalLastW && focalFirstW > 0) a.finalGainPctSum += ((focalLastW - focalFirstW) / focalFirstW) * 100;
  a.overloadStreakMaxSum += overloadStreakMax;
  if (gotDeload) a.deloadUsers++;
}

// ── main ──
const SEEDS = parseInt(process.env.SEEDS ?? '50', 10);
const WEEKS = parseInt(process.env.WEEKS ?? '10', 10);
await seedLibrary(db); takeSnapshot();
const t0 = __realNow();
for (const arch of ARCHETYPES) {
  for (let i = 0; i < SEEDS; i++) await runUser(arch, 5000 + i, WEEKS);
}

// ── verdicts vs coaching practice ──
const report: any = { seedsPerArchetype: SEEDS, weeks: WEEKS, secs: +((__realNow() - t0) / 1000).toFixed(1), archetypes: {}, verdicts: [] };
function verdict(name: string, ok: boolean, detail: string) { report.verdicts.push(`${ok ? 'PASS' : 'FAIL'} — ${name}: ${detail}`); }

for (const [name, a] of Object.entries(agg)) {
  const T = a.transitions; const total = T.weightUp + T.repsUp + T.hold + T.deload || 1;
  const r = {
    transitions: { weightUpPct: +(T.weightUp / total * 100).toFixed(1), repsUpPct: +(T.repsUp / total * 100).toFixed(1), holdPct: +(T.hold / total * 100).toFixed(1), deloadPct: +(T.deload / total * 100).toFixed(1) },
    avgFinalGainPct: +(a.finalGainPctSum / a.users).toFixed(1),
    avgMaxOverloadStreak: +(a.overloadStreakMaxSum / a.users).toFixed(2),
    deloadUserShare: +(a.deloadUsers / a.users).toFixed(2),
    layoff: { jumps: a.layoffJumps, eased: a.layoffEased },
    pain: { progressions: a.painProgressions, holds: a.painHolds },
  };
  report.archetypes[name] = r;
}

const A = report.archetypes;
verdict('newbie progresses like a novice should', A.newbie.avgFinalGainPct >= 10 && A.newbie.transitions.weightUpPct + A.newbie.transitions.repsUpPct >= 50, `gain=${A.newbie.avgFinalGainPct}% progressive-transitions=${(A.newbie.transitions.weightUpPct + A.newbie.transitions.repsUpPct).toFixed(1)}%`);
verdict('steady progresses slower than newbie', A.steady.avgFinalGainPct < A.newbie.avgFinalGainPct && A.steady.avgFinalGainPct > 0, `steady=${A.steady.avgFinalGainPct}% vs newbie=${A.newbie.avgFinalGainPct}%`);
verdict('plateaued lifter gets deloads, not endless grinding', A.plateaued.deloadUserShare >= 0.6, `deload-share=${A.plateaued.deloadUserShare}`);
verdict('personalization: gains ordered newbie > steady > plateaued', A.newbie.avgFinalGainPct > A.steady.avgFinalGainPct && A.steady.avgFinalGainPct > A.plateaued.avgFinalGainPct, `${A.newbie.avgFinalGainPct}% > ${A.steady.avgFinalGainPct}% > ${A.plateaued.avgFinalGainPct}%`);
verdict('sandbagger not pushed far past real capability', A.sandbagger.avgMaxOverloadStreak <= 2.5, `avg-max-overload-streak=${A.sandbagger.avgMaxOverloadStreak}`);
// Break-even is the right outcome for someone whose ratings carry no signal —
// the failure mode to prevent is the deload death-spiral (was −11.7%).
verdict('overrater no longer death-spirals', A.overrater.avgFinalGainPct >= 0, `gain=${A.overrater.avgFinalGainPct}% (honest raters gain ${A.steady.avgFinalGainPct}%)`);
verdict('inconsistent logger still trends upward', A.inconsistent.avgFinalGainPct > 0, `gain=${A.inconsistent.avgFinalGainPct}%`);
verdict('detrainer eased back after 2-week layoff', A.detrainer.layoff.eased > A.detrainer.layoff.jumps, `eased=${A.detrainer.layoff.eased} jumped=${A.detrainer.layoff.jumps}`);
verdict('pain notes stop load escalation', A.painreporter.pain.holds > A.painreporter.pain.progressions, `holds=${A.painreporter.pain.holds} progressions=${A.painreporter.pain.progressions}`);

console.log(JSON.stringify(report, null, 1));
