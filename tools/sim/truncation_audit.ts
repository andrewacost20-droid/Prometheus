/**
 * TRUNCATION AUDIT
 *
 * Two bugs so far had the identical shape:
 *
 *   - the hip hinge sat in slot 4 of the full-body templates
 *   - direct core work sat in slot 6 of the four days that had it
 *
 * In both cases the CONTENT was correct and the POSITION was fatal. Slots are
 * cut from the bottom when a time budget caps the exercise count, so anything
 * below the cut line silently never reaches a time-limited user. Nobody sees an
 * error; the program just quietly stops training something.
 *
 * Each was found by accident, and each needed its own bespoke rule afterwards.
 * This audit generalises: for every split, at every realistic exercise cap, it
 * truncates the templates the way the generator does and asks whether the
 * surviving slots still cover the movement patterns a week needs.
 *
 * Run: npx tsx truncation_audit.ts
 */
import { TEMPLATE_POOL } from './app/db/program';

/**
 * Patterns that must survive truncation, and how often per week.
 *
 * A week of training that never hinges, never pulls, or never trains legs is
 * broken regardless of how good the individual sessions are. These are the
 * floors, not targets — the trainer rubric enforces the fuller picture.
 */
const REQUIRED: Array<{ label: string; movements: string[]; minPerWeek: number; needsRoom?: number }> = [
  { label: 'push (horizontal/incline)', movements: ['mv_horiz_push', 'mv_incline_push'], minPerWeek: 2 },
  { label: 'pull (row/pulldown)',       movements: ['mv_horiz_pull', 'mv_vert_pull'],    minPerWeek: 2 },
  { label: 'squat pattern',             movements: ['mv_squat', 'mv_lunge'],             minPerWeek: 1 },
  { label: 'hinge pattern',             movements: ['mv_hip_hinge', 'mv_hip_thrust'],    minPerWeek: 1 },
  // `needsRoom` = the exercise cap below which this requirement is waived.
  // At 3-4 exercises a coach spends every slot on the fundamental patterns;
  // dropping direct delt and ab work there is correct prioritisation, not a bug.
  // Delts still get substantial indirect work from all the pressing.
  { label: 'overhead/shoulder',         movements: ['mv_vert_push', 'mv_lateral_raise'], minPerWeek: 1, needsRoom: 5 },
  { label: 'direct core',               movements: ['mv_core_anti_ext', 'mv_core_flex', 'mv_rotation'], minPerWeek: 1, needsRoom: 5 },
];

/** Day counts a user can pick, and the templates each split cycles through. */
const DAY_COUNTS = [2, 3, 4, 5, 6];

/** Realistic caps produced by maxExercisesForMinutes across goals and budgets. */
const CAPS = [3, 4, 5, 6];

interface Issue { split: string; days: number; cap: number; detail: string }
const issues: Issue[] = [];
let checked = 0;

const rows: any[] = [];

for (const [split, templates] of Object.entries(TEMPLATE_POOL)) {
  for (const days of DAY_COUNTS) {
    // resolveSplit() overrides PPL below 3 days to full body — that split never
    // reaches a user at 2 days, so auditing it would report a phantom failure.
    if (split === 'push_pull_legs' && days < 3) continue;
    for (const cap of CAPS) {
      checked++;

      // Mirror the generator: cycle through the template pool for `days` days,
      // and keep only the first `cap` slots of each — the rest are truncated.
      const counts = new Map<string, number>();
      for (let d = 0; d < days; d++) {
        const t = templates[d % templates.length];
        for (const slot of t.slots.slice(0, cap)) {
          counts.set(slot.movementId, (counts.get(slot.movementId) ?? 0) + 1);
        }
      }

      const missing: string[] = [];
      for (const req of REQUIRED) {
        if (req.needsRoom != null && cap < req.needsRoom) continue;
        const got = req.movements.reduce((n, m) => n + (counts.get(m) ?? 0), 0);
        // Scale the requirement down for very short weeks — a 2-day week cannot
        // deliver everything twice, and demanding it would flag correct programs.
        const need = days <= 2 ? Math.min(1, req.minPerWeek) : req.minPerWeek;
        if (got < need) missing.push(`${req.label} ${got}/${need}`);
      }

      if (missing.length > 0) {
        issues.push({ split, days, cap, detail: missing.join(', ') });
      }

      if (cap === 4) {
        rows.push({
          split, days, cap,
          push:  REQUIRED[0].movements.reduce((n, m) => n + (counts.get(m) ?? 0), 0),
          pull:  REQUIRED[1].movements.reduce((n, m) => n + (counts.get(m) ?? 0), 0),
          squat: REQUIRED[2].movements.reduce((n, m) => n + (counts.get(m) ?? 0), 0),
          hinge: REQUIRED[3].movements.reduce((n, m) => n + (counts.get(m) ?? 0), 0),
          delts: REQUIRED[4].movements.reduce((n, m) => n + (counts.get(m) ?? 0), 0),
          core:  REQUIRED[5].movements.reduce((n, m) => n + (counts.get(m) ?? 0), 0),
        });
      }
    }
  }
}

console.log(`Checked ${checked} combinations (split x days x exercise cap).\n`);
console.log('Pattern counts at a 4-exercise cap — the tightest realistic session:');
console.table(rows);

if (issues.length === 0) {
  console.log('\nPASS — every split survives truncation with its weekly patterns intact.');
} else {
  console.log(`\n${issues.length} combination(s) lose a required pattern when truncated:\n`);
  for (const i of issues.slice(0, 25)) {
    console.log(`  ${i.split.padEnd(16)} ${i.days}d, cap ${i.cap}  →  ${i.detail}`);
  }
  if (issues.length > 25) console.log(`  ...and ${issues.length - 25} more`);
}
process.exit(issues.length > 0 ? 1 : 0);
