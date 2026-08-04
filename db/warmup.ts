/**
 * Warm-up ramp sets.
 *
 * These are UI-only: they are never persisted, never counted toward volume, and
 * never seen by the progression engine. They exist so the user has a plan for
 * getting to the working weight instead of guessing.
 *
 * ── What was wrong with the previous version ──────────────────────────────
 * It always produced exactly two sets at 50% and 75%, for every compound at
 * every weight. That is fine at 135 lbs and bad at 405: the last ramp set was
 * 305 and the work set 405, a 100 lb jump with nothing in between. It also gave
 * a full ramp to every compound in the session, including the fourth one, by
 * which point the lifter is thoroughly warm.
 *
 * ── What it does now ──────────────────────────────────────────────────────
 * The number of ramp sets scales with the load, because the gap that needs
 * bridging scales with the load. And only the FIRST heavy exercise gets a full
 * ramp — later ones get a single primer set, which is what a lifter actually
 * does once they are already warm.
 */

export interface WarmupSet {
  weight: number;
  reps:   number;
}

/** Below this there is nothing meaningful to ramp up to. */
const MIN_WEIGHT_FOR_WARMUP = 60;

const round5 = (n: number) => Math.round(n / 5) * 5;

/**
 * Ramp percentages by working weight. Heavier lifts get more steps so the final
 * jump into the work set stays reasonable — the old two-set ramp left a 100 lb
 * gap at 405.
 */
function rampFor(workingWeight: number): Array<{ pct: number; reps: number }> {
  if (workingWeight >= 225) {
    return [
      { pct: 0.40, reps: 8 },
      { pct: 0.55, reps: 5 },
      { pct: 0.70, reps: 3 },
      { pct: 0.85, reps: 2 },
    ];
  }
  if (workingWeight >= 135) {
    return [
      { pct: 0.40, reps: 8 },
      { pct: 0.60, reps: 5 },
      { pct: 0.80, reps: 3 },
    ];
  }
  return [
    { pct: 0.50, reps: 8 },
    { pct: 0.75, reps: 4 },
  ];
}

/**
 * @param workingWeight  the top set's load
 * @param isCompound     isolation work does not need a ramp
 * @param exerciseIndex  position in the session; only the first heavy movement
 *                       gets a full ramp because the lifter is warm after that
 * @param enabled        user preference — some lifters warm up their own way
 */
export function buildWarmups(
  workingWeight: number,
  isCompound:    boolean,
  exerciseIndex: number = 0,
  enabled:       boolean = true,
): WarmupSet[] {
  if (!enabled) return [];
  if (!isCompound) return [];
  if (workingWeight < MIN_WEIGHT_FOR_WARMUP) return [];

  // Later compounds: one primer set to groove the movement pattern, not a full
  // ramp. Doing four ramp sets on your third exercise wastes the session.
  if (exerciseIndex > 0) {
    return [{ weight: round5(workingWeight * 0.6), reps: 5 }];
  }

  return rampFor(workingWeight).map(r => ({
    weight: round5(workingWeight * r.pct),
    reps:   r.reps,
  }));
}

/**
 * Largest step BETWEEN loads, including the final step into the work set.
 *
 * Deliberately ignores the first warm-up: starting at 160 for a 405 squat is
 * not a "160 lb jump", it is where you begin. Only the gaps you have to bridge
 * count, which is what makes this a useful measure of ramp quality.
 */
export function largestJump(workingWeight: number, warmups: WarmupSet[]): number {
  if (warmups.length === 0) return workingWeight;
  let max = 0;
  for (let i = 1; i < warmups.length; i++) {
    max = Math.max(max, warmups[i].weight - warmups[i - 1].weight);
  }
  return Math.max(max, workingWeight - warmups[warmups.length - 1].weight);
}
