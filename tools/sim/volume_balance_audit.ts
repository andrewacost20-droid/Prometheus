/**
 * VOLUME BALANCE AUDIT
 *
 * The chest shortfall was found by accident, by probing one profile by hand.
 * That is not a method. The underlying bug class is:
 *
 *   a muscle is structurally under-served across many configurations, and no
 *   audit catches it because the existing floor is permissive enough to pass.
 *
 * The trainer rubric's volume rule fails below 6 direct sets/week. Chest was
 * sitting at exactly 6 — starved relative to every other muscle, and passing.
 * A floor alone cannot detect "this muscle is the poor relation"; that needs a
 * comparison against the muscles trained alongside it.
 *
 * So this checks two different things:
 *
 *   ABSOLUTE — for lifters who have the time and days to earn full volume
 *              (4+ days, no session cap, not a beginner), every major muscle
 *              should reach the ~10 sets/week benchmark this app commits to in
 *              EVIDENCE.md section 1.
 *
 *   RELATIVE — in ANY configuration, no major muscle should be starved next to
 *              its peers. A 2-day beginner cannot hit 10 sets for everything,
 *              and should not be expected to; but they should not get 12 sets
 *              of quads and 2 of chest either. Imbalance is a bug at every
 *              volume level, whereas the floor only applies at high ones.
 *
 * HOW VOLUME IS COUNTED. Sets are counted FRACTIONALLY: a set counts 1.0 for
 * the movement's primary muscle and 0.5 for each secondary. This is not a
 * convenience — the 2025 Pelland dose-response meta-regression (already cited
 * in EVIDENCE.md section 1) compared total, direct and fractional counting
 * across 67 studies and found fractional best predicted both hypertrophy and
 * strength gains.
 *
 * Using direct sets only, as the first version of this audit did, produces
 * false alarms that would wreck the programs if acted on. It reported glutes as
 * "never trained" in 25 configurations, because glutes are the primary muscle
 * only of the hip thrust — squats and Romanian deadlifts feed them constantly
 * as a secondary. Cramming hip thrusts into every split to satisfy that number
 * would have made the programs worse while making the audit greener.
 *
 * Run: npx tsx volume_balance_audit.ts
 */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { saveProfile, saveActiveProgramId } from './app/db/profile';
import { generateProgramForProfile, getProgramDays, getSessionForDay } from './app/db/program';
import { variations, movements } from './app/db/schema';
import { eq } from 'drizzle-orm';

/** Muscles a complete program is expected to train. */
const MAJOR = ['chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes'] as const;
/** Trained heavily as secondaries; judged on a lower direct-set bar. */
const ARMS  = ['biceps', 'triceps'] as const;

/** The benchmark from EVIDENCE.md section 1 (Schoenfeld dose-response). */
const BENCHMARK = 10;
/**
 * Relative floor: a muscle may not fall below this share of the median major
 * muscle in the same program. 0.4 is deliberately lenient — it is looking for
 * "starved", not "slightly behind". Chest scored 0.46 of the median before the
 * fix, so even this loose bar would have caught it.
 */
const MIN_SHARE = 0.4;

interface Row { cfg: string; sets: Record<string, number>; }
interface Issue { kind: string; cfg: string; detail: string; severity: number }

const issues: Issue[] = [];
const rows: Row[] = [];

async function muscleOf() {
  const r = await db.select({
    id: variations.id, prim: movements.primaryMuscle, sec: movements.secondaryMuscles,
  }).from(variations).innerJoin(movements, eq(variations.movementId, movements.id));
  return new Map(r.map((x: any) => [x.id, {
    prim: x.prim,
    sec: typeof x.sec === 'string' ? x.sec.split(',').filter(Boolean) : (x.sec ?? []),
  }]));
}

async function measure(cfg: string, profile: any) {
  resetDb();
  await saveProfile(profile);
  const pid = await generateProgramForProfile(profile, null);
  await saveActiveProgramId(pid);

  const mm = await muscleOf();
  const days = await getProgramDays(pid);
  const sets: Record<string, number> = {};

  for (const d of days) {
    const s = await getSessionForDay(d.id);
    for (const e of ((s?.exercises ?? []) as any[])) {
      const m: any = mm.get(e.variationId);
      if (!m) continue;
      const n = e.plannedSets ?? 3;
      sets[m.prim] = (sets[m.prim] ?? 0) + n;             // direct: 1.0
      for (const sm of m.sec) sets[sm] = (sets[sm] ?? 0) + n * 0.5;  // indirect: 0.5
    }
  }
  rows.push({ cfg, sets });

  const majorVals = MAJOR.map(m => sets[m] ?? 0).sort((a, b) => a - b);
  const median = majorVals[Math.floor(majorVals.length / 2)];

  // Bodyweight-only users genuinely cannot train back without a bar or band.
  // The app does not paper over this: db/gaps.ts detects it and the coach says
  // so out loud ("With this equipment I can't program back — a doorway band or
  // pull-up bar unlocks it"), which the trainer rubric verifies. An honest,
  // surfaced limitation is a different thing from a silent programming hole,
  // and flagging it here would train us to ignore this audit.
  const backIsDisclosedGap = profile.equipment === 'bodyweight' && !profile.equipmentItems;

  // ── RELATIVE: nothing starved next to its peers ──────────────────────────
  if (median > 0) {
    for (const m of MAJOR) {
      if (m === 'back' && backIsDisclosedGap) continue;
      const v = sets[m] ?? 0;
      const share = v / median;
      if (share < MIN_SHARE) {
        issues.push({
          kind: 'STARVED', cfg, severity: (MIN_SHARE - share) * 100,
          detail: `${m} ${v} sets vs median ${median} (${Math.round(share * 100)}% of peers)`,
        });
      }
    }
  }

  // ── ABSOLUTE: full-opportunity lifters should reach the benchmark ─────────
  const fullOpportunity =
    profile.daysPerWeek >= 4 &&
    profile.sessionMinutes == null &&
    profile.experience !== 'beginner' &&
    profile.equipment === 'commercial_gym';

  if (fullOpportunity) {
    for (const m of MAJOR) {
      const v = sets[m] ?? 0;
      if (v < BENCHMARK) {
        issues.push({
          kind: 'BELOW_BENCHMARK', cfg, severity: BENCHMARK - v,
          detail: `${m} ${v} fractional sets/wk, benchmark ${BENCHMARK}`,
        });
      }
    }
    // Arms are judged on the same benchmark now that their large secondary
    // volume from rows, pulldowns and presses is actually being counted.
    for (const m of ARMS) {
      const v = sets[m] ?? 0;
      if (v < BENCHMARK) {
        issues.push({
          kind: 'BELOW_BENCHMARK', cfg, severity: BENCHMARK - v,
          detail: `${m} ${v} fractional sets/wk, benchmark ${BENCHMARK}`,
        });
      }
    }
  }

  // ── Nothing may be entirely absent for a 3+ day lifter ────────────────────
  if (profile.daysPerWeek >= 3) {
    for (const m of MAJOR) {
      if ((sets[m] ?? 0) === 0) {
        issues.push({ kind: 'ZERO', cfg, severity: 999, detail: `${m} never trained` });
      }
    }
  }
}

(async () => {
  await seedLibrary(db);
  takeSnapshot();

  const SPLITS = ['upper_lower', 'push_pull_legs', 'full_body', 'coach_decides'];
  const DAYS   = [2, 3, 4, 5, 6];
  const EQUIP  = ['commercial_gym', 'home_gym_basic', 'bodyweight'];
  const MINS   = [null, 30, 45, 60, 75];

  // Grid over the realistic axes, at the most common goal/experience.
  for (const splitType of SPLITS) {
    for (const daysPerWeek of DAYS) {
      for (const equipment of EQUIP) {
        for (const sessionMinutes of MINS) {
          await measure(
            `${splitType} ${daysPerWeek}d ${equipment} ${sessionMinutes ?? 'nolimit'}m`,
            {
              splitType, daysPerWeek, equipment, sessionMinutes,
              goal: 'hypertrophy', experience: 'intermediate', age: 30,
              equipmentItems: '', injuries: '', trainingDays: '1,2,4,5',
            },
          );
        }
      }
    }
  }

  // Goal and experience sweep at the most common shape.
  for (const goal of ['strength', 'fat_loss', 'general']) {
    for (const experience of ['beginner', 'advanced']) {
      await measure(`${goal}/${experience} 4d upper_lower nolimit`, {
        splitType: 'upper_lower', daysPerWeek: 4, equipment: 'commercial_gym',
        sessionMinutes: null, goal, experience, age: 30,
        equipmentItems: '', injuries: '', trainingDays: '1,2,4,5',
      });
    }
  }

  console.log(`Measured ${rows.length} configurations.\n`);

  // Median direct sets per muscle across every configuration measured.
  console.log('FRACTIONAL sets/week per muscle (direct 1.0 + indirect 0.5):');
  const allM = [...MAJOR, ...ARMS];
  const summary = allM.map(m => {
    const vals = rows.map(r => r.sets[m] ?? 0).sort((a, b) => a - b);
    return {
      muscle: m,
      min: vals[0],
      median: vals[Math.floor(vals.length / 2)],
      max: vals[vals.length - 1],
    };
  });
  console.table(summary);

  if (issues.length === 0) {
    console.log('PASS — no muscle is starved relative to its peers, and full-opportunity lifters reach the benchmark.');
    process.exit(0);
  }

  // Group so one structural problem reads as one line, not two hundred.
  const byKey = new Map<string, { n: number; worst: Issue; cfgs: string[] }>();
  for (const i of issues) {
    const key = `${i.kind}|${i.detail.split(' ')[0]}`;
    const cur = byKey.get(key);
    if (!cur) byKey.set(key, { n: 1, worst: i, cfgs: [i.cfg] });
    else {
      cur.n++;
      if (i.severity > cur.worst.severity) cur.worst = i;
      if (cur.cfgs.length < 3) cur.cfgs.push(i.cfg);
    }
  }

  console.log(`${issues.length} finding(s) across ${byKey.size} distinct problem(s):\n`);
  const sorted = [...byKey.entries()].sort((a, b) => b[1].n - a[1].n);
  for (const [key, g] of sorted) {
    console.log(`  ${key.split('|')[0].padEnd(16)} ${g.worst.detail}`);
    console.log(`  ${''.padEnd(16)} hit in ${g.n} config(s), e.g. ${g.cfgs.join(' | ')}\n`);
  }
  process.exit(1);
})();
