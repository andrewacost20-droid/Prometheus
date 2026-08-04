/**
 * SELECTION QUALITY AUDIT
 *
 * The trainer rubric checks sets, reps, rest, volume and coverage. It does NOT
 * check whether the specific exercise chosen is the best available one — so
 * "Lying Cambered Barbell Row" instead of "Bent Over Barbell Row" passes every
 * other test in this folder.
 *
 * This audit ranks every movement for every equipment setup and experience level
 * and asks: is the top pick what a coach would have reached for?
 *
 * Run: npx tsx selection_audit.ts
 */
import { db } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { variations, movements } from './app/db/schema';
import { scoreVariation, inferEquipment } from './app/db/program';
import { itemsForProfile, fitsOwnedItems } from './app/db/equipmentCatalog';

const SETUPS: Array<[string, string, string]> = [
  ['Commercial gym',      'commercial_gym', ''],
  ['Home: barbell+DB+flat bench', 'home_gym_basic', 'barbell,dumbbells,flat_bench,pull_up_bar'],
  ['Home: full',          'home_gym_basic', ''],
  ['Dumbbells only',      'home_gym_basic', 'dumbbells,adjustable_bench'],
  ['Bodyweight + bar',    'bodyweight',     ''],
  ['Bands only',          'bodyweight',     'resistance_bands'],
];

const EXPS = ['beginner', 'intermediate', 'advanced'];

/**
 * Words that mark a variation as a specialty or awkward pick. A coach reaching
 * for "the row" does not mean the cambered-bar lying version.
 */
const OBSCURE = [
  'cambered', 'sissy', 'zercher', 'anderson', 'jefferson', 'landmine',
  'sling shot', 'slingshot', 'board press', 'spoto', 'larsen', 'pin press',
  'bradford', 'javelin', 'kroc', 'meadows', 'seal row', 'pendlay',
  'hise', 'jm press', 'tate press', 'svend',
];

/** Movements a novice should not be handed as their main lift. */
const ADVANCED_FOR_BEGINNERS = [
  'sissy', 'nordic', 'zercher', 'overhead squat', 'z-press', 'z press',
  'snatch', 'clean', 'jerk', 'pistol', 'shrimp squat', 'dragon flag',
  'planche', 'muscle-up', 'muscle up', 'iron cross', 'good morning',
];

interface Issue { kind: string; detail: string }
const issues: Issue[] = [];
let checked = 0;

await seedLibrary(db);

const allMovements = await db.select({ id: movements.id, compound: movements.isCompound }).from(movements);
const allVariations = await db
  .select({ name: variations.name, equipment: variations.equipment, movementId: variations.movementId })
  .from(variations);

const report: any[] = [];

for (const [setupName, equipment, items] of SETUPS) {
  const owned = itemsForProfile(equipment, items);

  for (const exp of EXPS) {
    for (const mv of allMovements) {
      const pool = allVariations
        .filter(v => v.movementId === mv.id)
        .filter(v => fitsOwnedItems(v.name!, v.equipment, owned));
      if (pool.length === 0) continue;   // nothing available is a coverage issue, not selection

      checked++;
      const ranked = pool
        .map(v => ({ v, s: scoreVariation(v.name!, mv.id!, equipment, exp, v.equipment) }))
        .sort((a, b) => b.s - a.s || a.v.name!.length - b.v.name!.length || a.v.name!.localeCompare(b.v.name!))
        // Mirror the generator: a negative score means the slot is skipped
        // entirely rather than filled with a poor exercise.
        .filter(r => r.s >= 0);
      if (ranked.length === 0) continue;

      const top = ranked[0];
      const n = top.v.name!.toLowerCase();
      const tag = `${setupName} / ${exp} / ${mv.id}`;

      // 1. Obscure specialty variant chosen as the top pick
      // Exception: for a bodyweight-only trainee past the novice stage, some
      // "specialty" movements are the ONLY option for that pattern and are
      // genuinely appropriate. A sissy squat is a reasonable advanced bodyweight
      // quad exercise when no machine exists; it is not reasonable for a novice,
      // which the beginner rule below still catches.
      const bodyweightOnly = equipment === 'bodyweight';
      const obscureHit = OBSCURE.find(o => n.includes(o));
      if (obscureHit && !(bodyweightOnly && exp !== 'beginner')) {
        issues.push({ kind: 'obscure variant is the top pick', detail: `${tag}: "${top.v.name}" (matched "${obscureHit}")` });
      }

      // 2. Beginner handed an advanced movement
      if (exp === 'beginner') {
        const advHit = ADVANCED_FOR_BEGINNERS.find(a => n.includes(a));
        if (advHit) {
          issues.push({ kind: 'beginner given an advanced movement', detail: `${tag}: "${top.v.name}" (matched "${advHit}")` });
        }
      }

      // 3. Bodyweight chosen while a LOADABLE option was available to this user
      const topEq = top.v.equipment ?? inferEquipment(top.v.name!);
      const isCore = (mv.id ?? '').startsWith('mv_core') || mv.id === 'mv_rotation';
      if (topEq === 'bodyweight' && equipment !== 'bodyweight' && !isCore) {
        const loadable = pool.find(v => {
          const e = v.equipment ?? inferEquipment(v.name!);
          return e === 'barbell' || e === 'dumbbell' || e === 'machine' || e === 'cable';
        });
        if (loadable) {
          issues.push({ kind: 'bodyweight picked over an available loaded option', detail: `${tag}: chose "${top.v.name}" over "${loadable.name}"` });
        }
      }

      // 4. A clearly better-known alternative scored the SAME (tie) — order of
      //    the query then decides, which is not a coaching decision.
      const tied = ranked.filter(r => r.s === top.s);
      if (tied.length > 1) {
        const shortest = tied.reduce((a, b) => (a.v.name!.length <= b.v.name!.length ? a : b));
        // Only a problem if the alternative is meaningfully plainer. Choosing
        // between two equally-qualified variants is arbitrary but not wrong.
        if (shortest.v.name !== top.v.name && top.v.name!.length - shortest.v.name!.length > 4) {
          issues.push({ kind: 'tie broken by query order, not by quality', detail: `${tag}: "${top.v.name}" tied with "${shortest.v.name}" at ${top.s}` });
        }
      }

      if (setupName === 'Home: barbell+DB+flat bench' && exp === 'beginner') {
        report.push({ movement: mv.id, pick: top.v.name, score: top.s, pool: pool.length });
      }
    }
  }
}

console.log(`Ranked ${checked} movement x setup x experience combinations.\n`);

if (issues.length === 0) {
  console.log('No selection-quality problems found.');
} else {
  const byKind = new Map<string, Issue[]>();
  for (const i of issues) {
    if (!byKind.has(i.kind)) byKind.set(i.kind, []);
    byKind.get(i.kind)!.push(i);
  }
  console.log(`${issues.length} issue(s) across ${byKind.size} kind(s):\n`);
  for (const [kind, list] of byKind) {
    console.log(`${kind} — ${list.length}`);
    for (const i of list.slice(0, 10)) console.log(`   ${i.detail}`);
    if (list.length > 10) console.log(`   ...and ${list.length - 10} more`);
    console.log();
  }
}

console.log("\nTop picks for the screenshot profile (home barbell+DB+flat bench, beginner):");
console.table(report);
process.exit(issues.length > 0 ? 1 : 0);
