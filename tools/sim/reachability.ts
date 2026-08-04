/**
 * EXERCISE REACHABILITY REPORT
 *
 * "Audit all 547 exercises" is the honest instinct, but it treats every row as
 * equally dangerous, and they are not. An error in an exercise the coach
 * prescribes lands in someone's workout without them asking for it. An error in
 * an exercise that only appears if a user goes hunting for it in the library is
 * a much smaller problem, and one they can see for themselves.
 *
 * So this measures which tier each exercise is in:
 *
 *   TIER 1  PRESCRIBED  — the coach selects it. Errors reach users unprompted.
 *   TIER 2  SUGGESTED   — offered in the swap sheet. Reachable by one tap.
 *   TIER 3  BROWSE ONLY — visible in the library, never proposed.
 *
 * The point is to make "review every exercise" a finishable job by doing the
 * dangerous ones first, and to know exactly how much of the library actually
 * matters before spending days on it.
 *
 * Run: npx tsx reachability.ts
 */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { saveProfile, saveActiveProgramId } from './app/db/profile';
import { generateProgramForProfile, getProgramDays, getSessionForDay } from './app/db/program';
import { getSuggestedSwaps } from './app/db/swap';
import { variations, movements } from './app/db/schema';
import { eq } from 'drizzle-orm';
import { writeFileSync } from 'fs';

const prescribed = new Set<string>();
const suggested  = new Set<string>();
/** How many distinct configurations prescribed each exercise. */
const hits = new Map<string, number>();

const SPLITS = ['upper_lower', 'push_pull_legs', 'full_body'];
const DAYS   = [2, 3, 4, 5, 6];
const EQUIP: Array<[string, string]> = [
  ['commercial_gym', ''],
  ['home_gym_basic', ''],
  ['bodyweight', ''],
  ['bodyweight', 'dumbbells,pull_up_bar,resistance_bands'],
  ['commercial_gym', 'barbell,dumbbells,flat_bench,squat_rack,pull_up_bar'],
];
const MINS  = [null, 30, 45, 60, 75];
const GOALS = ['hypertrophy', 'strength', 'fat_loss', 'general'];
const EXPS  = ['beginner', 'intermediate', 'advanced'];
const INJ   = ['', 'shoulder', 'lower_back', 'knee', 'shoulder,knee'];

(async () => {
  await seedLibrary(db);
  takeSnapshot();

  let configs = 0;

  for (const splitType of SPLITS) {
    for (const daysPerWeek of DAYS) {
      for (const [equipment, equipmentItems] of EQUIP) {
        for (const sessionMinutes of MINS) {
          // Goal / experience / injury rotate rather than multiply, to keep the
          // sweep finishable while still covering every value many times.
          const goal       = GOALS[configs % GOALS.length];
          const experience = EXPS[configs % EXPS.length];
          const injuries   = INJ[configs % INJ.length];
          configs++;

          resetDb();
          const profile: any = {
            splitType, daysPerWeek, equipment, equipmentItems, sessionMinutes,
            goal, experience, injuries, age: 30, trainingDays: '1,2,4,5',
          };
          await saveProfile(profile);
          const pid = await generateProgramForProfile(profile, null);
          await saveActiveProgramId(pid);

          for (const d of await getProgramDays(pid)) {
            const s = await getSessionForDay(d.id);
            for (const e of ((s?.exercises ?? []) as any[])) {
              prescribed.add(e.variationId);
              hits.set(e.variationId, (hits.get(e.variationId) ?? 0) + 1);
            }
          }
        }
      }
    }
  }

  // Tier 2: everything the swap sheet would offer for each prescribed exercise,
  // sampled across equipment levels.
  const meta = new Map<string, any>(
    (await db.select({
      id: variations.id, name: variations.name, mv: variations.movementId,
      mvName: movements.name, equip: variations.equipment,
    }).from(variations).innerJoin(movements, eq(variations.movementId, movements.id)))
      .map((r: any) => [r.id, r]),
  );

  for (const id of prescribed) {
    const m = meta.get(id);
    if (!m) continue;
    for (const [equipment, equipmentItems] of EQUIP) {
      const sugg = await getSuggestedSwaps(m.mv, id, equipment, 'intermediate', equipmentItems, '');
      for (const s of sugg) suggested.add((s as any).variationId ?? (s as any).id);
    }
  }

  const all = [...meta.keys()];
  const tier2 = [...suggested].filter(id => !prescribed.has(id));
  const tier3 = all.filter(id => !prescribed.has(id) && !suggested.has(id));

  console.log(`Swept ${configs} configurations over ${all.length} exercises.\n`);
  console.log(`  TIER 1  PRESCRIBED   ${String(prescribed.size).padStart(3)}  the coach picks these itself`);
  console.log(`  TIER 2  SUGGESTED    ${String(tier2.length).padStart(3)}  offered in the swap sheet`);
  console.log(`  TIER 3  BROWSE ONLY  ${String(tier3.length).padStart(3)}  never proposed to anyone\n`);

  const ranked = [...hits.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => ({ n, name: meta.get(id)?.name ?? id, movement: meta.get(id)?.mvName ?? '?' }));

  console.log('Most-prescribed exercises (these carry the most risk):');
  console.table(ranked.slice(0, 20));

  // Write the review worklist, highest exposure first.
  const lines = [
    '# Tier 1 — exercises the coach prescribes',
    '',
    '| # | Exercise | Filed as | Configs |',
    '|---|---|---|---|',
    ...ranked.map((r, i) => `| ${i + 1} | ${r.name} | ${r.movement} | ${r.n} |`),
    '',
    '# Tier 2 — offered as swaps',
    '',
    '| Exercise | Filed as |',
    '|---|---|',
    ...tier2.map(id => `| ${meta.get(id)?.name} | ${meta.get(id)?.mvName} |`),
  ];
  writeFileSync('REVIEW_WORKLIST.md', lines.join('\n'));
  console.log('\nWrote REVIEW_WORKLIST.md');
})();
