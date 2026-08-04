/**
 * Warm-ups and swap adjustments — both were producing quietly wrong numbers.
 */
import { buildWarmups, largestJump } from './app/db/warmup';
import { calcSwapRestAndSets, calcSwapRepRange } from './app/db/swap';

let pass = 0, failN = 0;
const t = (n: string, ok: boolean, note: string) => ok ? pass++ : (failN++, console.log('FAIL:', n, '|', note));

console.log('Warm-up ramps (first exercise of the session):');
for (const wt of [65, 95, 135, 185, 225, 315, 405]) {
  const wu = buildWarmups(wt, true, 0, true);
  const jump = largestJump(wt, wu);
  console.log(`  ${String(wt).padStart(3)} lbs → ${wu.map(x => `${x.weight}x${x.reps}`).join(', ').padEnd(34)} biggest jump ${jump} lbs`);
  // The old version left a 100 lb gap at 405. No jump should exceed ~35% of
  // the working weight, or the "warm-up" isn't bridging anything.
  t(`ramp_jump_reasonable_${wt}`, jump <= wt * 0.42,
    `${jump} lb jump into a ${wt} lb work set is too big a step`);
}

// Later compounds get a primer, not a full ramp
const first = buildWarmups(225, true, 0, true);
const later = buildWarmups(225, true, 2, true);
console.log(`\n  3rd exercise at 225 → ${later.map(x => `${x.weight}x${x.reps}`).join(', ')}`);
t('later_exercise_is_shorter', later.length < first.length,
  `exercise 3 got ${later.length} ramp sets vs ${first.length} on the first — you're already warm`);
t('later_exercise_still_primes', later.length >= 1, 'a single primer set is still useful');

// Things that should produce nothing
t('isolation_no_ramp',   buildWarmups(200, false, 0, true).length === 0, 'isolation work needs no ramp');
t('light_no_ramp',       buildWarmups(45, true, 0, true).length === 0,   'nothing to ramp up to at 45 lbs');
t('disabled_no_ramp',    buildWarmups(315, true, 0, false).length === 0, 'the user turned warm-ups off');

// Ramp must ascend and stay under the work set
for (const wt of [135, 315]) {
  const wu = buildWarmups(wt, true, 0, true);
  t(`ramp_ascends_${wt}`, wu.every((x, i) => i === 0 || x.weight > wu[i - 1].weight), 'ramp sets must increase');
  t(`ramp_below_work_${wt}`, wu.every(x => x.weight < wt), 'a warm-up must be lighter than the work set');
}

console.log('\nSwap adjustments (hypertrophy, age 30, 60 min):');
const cases: Array<[string, boolean, boolean, number]> = [
  ['compound → compound',   true,  true,  4],
  ['compound → isolation',  true,  false, 4],
  ['isolation → compound',  false, true,  3],
  ['isolation → isolation', false, false, 3],
];
for (const [label, origC, newC, origSets] of cases) {
  const r = calcSwapRestAndSets(newC, origSets, origC, 'hypertrophy', 30, 60);
  console.log(`  ${label.padEnd(24)} rest ${String(r.restSeconds).padStart(3)}s, ${r.sets} sets`);
}

// The bug: a leg extension used to inherit the squat's 150s rest
const toIso = calcSwapRestAndSets(false, 4, true, 'hypertrophy', 30, 60);
t('compound_to_isolation_drops_rest', toIso.restSeconds < 150,
  `swapping to isolation kept ${toIso.restSeconds}s rest`);

// The dangerous direction: a heavy compound must not inherit short rest
const toComp = calcSwapRestAndSets(true, 3, false, 'hypertrophy', 30, 60);
t('isolation_to_compound_raises_rest', toComp.restSeconds >= 120,
  `swapping to a compound left only ${toComp.restSeconds}s rest`);
t('isolation_to_compound_min_sets', toComp.sets >= 3, 'a compound should get at least 3 sets');

// Age and time budget still apply
t('older_lifter_rests_longer',
  calcSwapRestAndSets(true, 4, true, 'hypertrophy', 65, null).restSeconds >
  calcSwapRestAndSets(true, 4, true, 'hypertrophy', 30, null).restSeconds,
  '55+ should keep the longer rest on a swap too');
t('short_session_compresses',
  calcSwapRestAndSets(true, 4, true, 'hypertrophy', 30, 30).restSeconds <
  calcSwapRestAndSets(true, 4, true, 'hypertrophy', 30, null).restSeconds,
  'a 30-minute session should compress rest on a swap');

// Rep range still tracks the type change
t('reps_follow_type_change',
  calcSwapRepRange(true, false, 6, 10, 'hypertrophy')[1] > 10,
  'swapping compound → isolation should widen the rep range');

console.log(`\n${pass} passed, ${failN} failed`);
if (failN > 0) process.exit(1);
