/**
 * Scheduled deloads.
 *
 * The engine already deloads *reactively* — when you stall or grind. But
 * fatigue accumulates even when progress looks fine, which is why planned
 * light weeks are standard practice. This adds the proactive half.
 *
 * Design rules:
 *  - Suggested, never imposed. The coach proposes at the start of a week and
 *    the user accepts or declines.
 *  - A deload week keeps the same exercises and movement patterns (so the
 *    habit and the skill practice continue) while cutting volume and load.
 *  - Declining snoozes the suggestion for a week rather than silencing it.
 */

import type { UserProfile } from './profile';

/** Volume and load multipliers applied during a deload week. */
export const DELOAD_SETS_MULT   = 0.6;   // ~40% less volume
export const DELOAD_WEIGHT_MULT = 0.9;   // ~10% lighter

const WEEK = 7 * 86_400_000;

function weekStartMs(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  return d.getTime();
}

/** Is the user currently inside a deload week? */
export function isDeloadWeek(profile: Pick<UserProfile, 'deloadWeekStart'> | null | undefined): boolean {
  const start = profile?.deloadWeekStart;
  if (!start) return false;
  const startMs = start instanceof Date ? start.getTime() : Number(start);
  return weekStartMs(Date.now()) === weekStartMs(startMs);
}

/**
 * Should the coach suggest a deload this week?
 *
 * Triggers after 6 consecutive training weeks without one — inside the common
 * 4-8 week window, leaning conservative so it doesn't interrupt momentum. Also
 * requires the user to actually have been training (weeksTrained), so someone
 * who trains sporadically isn't told to rest.
 */
export function shouldSuggestDeload(
  profile: Pick<UserProfile, 'lastDeloadAt' | 'deloadWeekStart'> | null | undefined,
  weeksTrainedRecently: number,
  firstSessionAt: Date | null,
): boolean {
  if (!profile) return false;
  if (isDeloadWeek(profile)) return false;
  if (weeksTrainedRecently < 5) return false;   // needs a real training block behind it

  const last = profile.lastDeloadAt
    ? (profile.lastDeloadAt instanceof Date ? profile.lastDeloadAt.getTime() : Number(profile.lastDeloadAt))
    : (firstSessionAt ? firstSessionAt.getTime() : null);
  if (last == null) return false;

  return Date.now() - last >= 6 * WEEK;
}

/** Human-readable reason, shown on the suggestion card. */
export function deloadRationale(weeksTrained: number): string {
  return `You've put in ${weeksTrained} solid weeks. A lighter week now lets the fatigue clear so the next block starts fresh — same exercises, about 40% fewer sets, 10% lighter.`;
}
