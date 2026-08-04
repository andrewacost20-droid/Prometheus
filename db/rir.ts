/**
 * Target reps-in-reserve — the coach's prescription for how close to failure
 * each set should be.
 *
 * Reporting RIR after the fact only tells the coach what happened. Prescribing
 * it tells the user how hard to push, which is how proximity-to-failure is
 * actually programmed. The user still reports what they had left, and the two
 * together drive progression.
 *
 * Values reflect common evidence-based practice:
 *  - Hypertrophy responds well to sets taken close to failure (~0-2 RIR),
 *    with compounds kept slightly further away to protect technique/recovery.
 *  - Strength work stays further from failure (~2-3 RIR) so bar speed and
 *    technique hold up across heavy sets.
 *  - Beginners leave more in reserve — technique before intensity.
 *  - Deload weeks are deliberately easy (~4-5 RIR).
 */

export interface RirTarget {
  min: number;
  max: number;
  label: string;   // shown on the exercise card
}

export function targetRir(
  goal: string,
  isCompound: boolean,
  experience: string | null | undefined,
  isDeload: boolean,
): RirTarget {
  if (isDeload) {
    return { min: 4, max: 5, label: 'Leave 4-5 reps in reserve — this week is recovery' };
  }

  let min: number, max: number;
  switch (goal) {
    case 'strength':
      min = 2; max = 3;
      break;
    case 'hypertrophy':
      if (isCompound) { min = 1; max = 2; } else { min = 0; max = 1; }
      break;
    case 'fat_loss':
      min = 2; max = 3;
      break;
    default: // general fitness
      min = 2; max = 3;
  }

  // Novices leave an extra rep — technique and recovery come first. The floor of
  // 2 matters: hypertrophy isolation is 0-1 RIR, and +1 would still leave a
  // beginner working to 1 rep from failure on movements where their own
  // rep-count estimate is least reliable. The trainer rubric asserts this.
  if (experience === 'beginner') {
    min = Math.max(2, min + 1);
    max = Math.max(3, max + 1);
  }

  const label =
    max === 0 ? 'Take this set to failure'
    : min === 0 ? `Leave 0-${max} reps in reserve — near failure`
    : `Leave ${min}-${max} reps in reserve`;

  return { min, max, label };
}

/** The 1-5 rating the user gives maps back to an approximate RIR. */
export function ratingToRir(rating: number): number {
  switch (rating) {
    case 1: return 5;   // Easy    — 5+ left
    case 2: return 4;   // Light   — 4 left
    case 3: return 3;   // Solid   — 3 left
    case 4: return 1.5; // Hard    — 1-2 left
    default: return 0;  // Max     — nothing left
  }
}
