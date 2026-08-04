/**
 * Coach brain scenario suite — canonical coaching situations, checked against
 * calcProgression's actual decisions. Run after setup.sh: `npx tsx brain_test.ts`
 */
import { calcProgression, LastPerformance } from './app/db/progression';

let pass = 0, failN = 0;
function t(name: string, got: any, want: (g: any) => boolean, note: string) {
  if (want(got)) pass++;
  else { failN++; console.log('FAIL:', name, '→', JSON.stringify(got), '|', note); }
}
const L = (weight: number, reps: number[], rating: number | null, note: string | null = null, daysAgo = 3): LastPerformance =>
  ({ weight, reps, rating, note, startedAt: Date.now() - daysAgo * 86_400_000 });

// Double progression
t('top_range_upper_+5', calcProgression(L(135, [10, 10, 10], 3), 6, 10, 'mv_horiz_push'),
  g => g.weight === 140 && g.targetReps === 6, 'smallest-increment load progression');
t('top_range_lower_+10', calcProgression(L(225, [10, 10, 10], 3), 6, 10, 'mv_squat'),
  g => g.weight === 235 && g.targetReps === 6, 'bigger jumps on lower-body compounds');
t('mid_range_+1rep', calcProgression(L(135, [8, 8, 7], 3), 6, 10, 'mv_horiz_push'),
  g => g.weight === 135 && g.targetReps === 8, 'add reps before load');
t('top_but_maxed_still_progresses', calcProgression(L(135, [10, 10, 10], 5), 6, 10, 'mv_horiz_push'),
  g => g.weight === 140, 'objective reps outrank the subjective rating');

// Failure handling
t('grinder_clear_miss_backoff', calcProgression(L(200, [5, 4, 4], 5), 6, 10, 'mv_horiz_push'),
  g => g.weight === 180 && g.targetReps === 6, 'missed floor by 2+ at RPE10 → ~10% back-off');
t('grinder_one_rep_short_consolidates', calcProgression(L(200, [6, 6, 5], 5), 6, 10, 'mv_horiz_push'),
  g => g.weight === 200, 'one rep under the floor is not a deload');
t('stall_deload_5pct', calcProgression(L(185, [7, 6, 6], 5), 6, 10, 'mv_horiz_push', null, L(185, [7, 7, 6], 5)),
  g => g.weight < 185 && g.weight >= 170, 'two max-effort sessions, no progress → gentle step back');
t('no_stall_when_progressing', calcProgression(L(185, [8, 8, 7], 5), 6, 10, 'mv_horiz_push', null, L(185, [7, 7, 6], 5)),
  g => g.weight === 185 && g.targetReps === 8, 'grinding but improving → keep going');

// Notes — the coach listens
t('pain_note_holds_load', calcProgression(L(155, [8, 8, 8], 3, 'sharp pain in shoulder'), 6, 10, 'mv_horiz_push'),
  g => g.weight === 155 && /pain/i.test(g.coachNote ?? ''), 'pain freezes escalation even after a good session');
t('light_note_jumps_early', calcProgression(L(100, [8, 8, 7], 2, 'felt really light today'), 6, 10, 'mv_horiz_push'),
  g => g.weight === 105, 'explicit "too easy" feedback skips the rep grind');
t('light_note_ignored_below_floor', calcProgression(L(100, [5, 5, 4], 2, 'felt light'), 6, 10, 'mv_horiz_push'),
  g => g.weight === 100, 'said light but missed the floor → not credible, hold');

// RIR prescription loop
t('rir_far_from_target_adds_load', calcProgression(L(100, [8, 8, 8], 2), 6, 10, 'mv_horiz_push'),
  g => g.weight === 105 && /spare|reps/i.test(g.coachNote ?? ''), 'reported 4+ RIR at the floor → load was too light');
t('rir_on_target_holds', calcProgression(L(100, [8, 8, 7], 4), 6, 10, 'mv_horiz_push'),
  g => g.weight === 100, 'reported 1-2 RIR is on target for hypertrophy compounds');

// Layoffs
t('long_layoff_eases_10pct', calcProgression(L(200, [8, 8, 8], 3, null, 25), 6, 10, 'mv_squat', null, null, { daysSinceLast: 25 }),
  g => g.weight <= 185 && /break|back/i.test(g.coachNote ?? ''), '3+ weeks off → ease back in');
t('short_layoff_holds', calcProgression(L(200, [8, 8, 8], 3, null, 16), 6, 10, 'mv_squat', null, null, { daysSinceLast: 16 }),
  g => g.weight === 200, '2 weeks off → match last loads, no progression');

// Beginners + baselines + bodyweight
t('beginner_linear_progression', calcProgression(L(95, [6, 6, 6], 2), 6, 10, 'mv_squat', null, null, { experience: 'beginner' }),
  g => g.weight === 105, 'novices add load per session while it is easy');
t('baseline_seed_rounds', calcProgression(null, 6, 10, 'mv_squat', 137),
  g => g.weight === 135 && g.targetReps === 6, 'intake baseline rounds to plate math');
t('fresh_no_data_zero', calcProgression(null, 6, 10, 'mv_squat'),
  g => g.weight === 0, 'no data → no invented prescription');
t('bodyweight_no_load_jump', calcProgression(L(0, [20, 20, 20], 3), 10, 20, 'mv_lunge'),
  g => g.weight === 0 && /variation|load/i.test(g.coachNote ?? ''), 'bodyweight progresses reps, never "+10 from 0"');

// Sanity bounds
t('rep_target_capped', calcProgression(L(100, [10, 10, 9], 4), 6, 10, 'mv_horiz_push'),
  g => g.targetReps <= 10, 'target never exceeds range ceiling');
t('backoff_always_reduces', calcProgression(L(30, [4, 3, 3], 5), 6, 10, 'mv_horiz_push'),
  g => g.weight < 30, 'deload must reduce load even at tiny weights');

console.log(`\n${pass} passed, ${failN} failed`);
if (failN > 0) process.exit(1);
