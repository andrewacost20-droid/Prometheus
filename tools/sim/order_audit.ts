/**
 * EXERCISE ORDER AUDIT
 *
 * Order matters as much as selection. Doing lateral raises before overhead
 * press means the press is done with pre-fatigued delts; putting a heavy
 * compound last means it gets the least energy. The standard rule is compounds
 * before isolation, heaviest and most technical first.
 *
 * No audit checked this — selection_audit checks WHICH exercise, truncation
 * checks WHAT SURVIVES, neither checks the sequence.
 */
import { TEMPLATE_POOL } from './app/db/program';

/** Movements that are compound lifts. Everything else is accessory work. */
const COMPOUND = new Set([
  'mv_horiz_push', 'mv_incline_push', 'mv_vert_push',
  'mv_horiz_pull', 'mv_vert_pull',
  'mv_squat', 'mv_lunge', 'mv_hip_hinge', 'mv_hip_thrust', 'mv_carry',
]);

/**
 * Accessories that directly pre-fatigue a compound. Doing these first
 * compromises the heavy lift that follows.
 */
const PREFATIGUES: Record<string, string[]> = {
  mv_lateral_raise: ['mv_vert_push', 'mv_incline_push', 'mv_horiz_push'],
  mv_rear_delt:     ['mv_vert_push'],
  mv_triceps_ext:   ['mv_horiz_push', 'mv_incline_push', 'mv_vert_push'],
  mv_biceps_curl:   ['mv_horiz_pull', 'mv_vert_pull'],
  mv_leg_curl:      ['mv_hip_hinge', 'mv_squat'],
  mv_leg_ext:       ['mv_squat', 'mv_lunge'],
  mv_core_anti_ext: ['mv_squat', 'mv_hip_hinge'],   // a fatigued core is a safety issue
  mv_core_flex:     ['mv_squat', 'mv_hip_hinge'],
};

interface Issue { day: string; detail: string }
const issues: Issue[] = [];
let checked = 0;
const rows: any[] = [];

for (const [split, templates] of Object.entries(TEMPLATE_POOL)) {
  for (const t of templates) {
    checked++;
    const slots = t.slots.map(s => s.movementId);

    // 1. No compound may appear after an isolation exercise.
    const firstIso = slots.findIndex(m => !COMPOUND.has(m));
    if (firstIso >= 0) {
      const lateCompound = slots.findIndex((m, i) => i > firstIso && COMPOUND.has(m));
      if (lateCompound >= 0) {
        issues.push({ day: t.name, detail: `compound "${slots[lateCompound]}" at slot ${lateCompound + 1}, after isolation at slot ${firstIso + 1}` });
      }
    }

    // 2. No accessory may pre-fatigue a compound that comes later.
    slots.forEach((m, i) => {
      for (const victim of PREFATIGUES[m] ?? []) {
        const at = slots.indexOf(victim);
        if (at > i) {
          issues.push({ day: t.name, detail: `"${m}" (slot ${i + 1}) pre-fatigues "${victim}" (slot ${at + 1})` });
        }
      }
    });

    rows.push({
      split, day: t.name,
      order: slots.map(m => (COMPOUND.has(m) ? 'C' : 'i')).join(''),
      compoundsFirst: firstIso === -1 || !slots.some((m, i) => i > firstIso && COMPOUND.has(m)),
    });
  }
}

console.log(`Checked ${checked} template days.  C = compound, i = isolation\n`);
console.table(rows);

if (issues.length === 0) {
  console.log('\nPASS — compounds always come before accessories, and nothing pre-fatigues a later lift.');
} else {
  console.log(`\n${issues.length} ordering problem(s):\n`);
  for (const i of issues) console.log(`  ${i.day.padEnd(14)} ${i.detail}`);
}
process.exit(issues.length > 0 ? 1 : 0);
