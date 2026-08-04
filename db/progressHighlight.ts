/**
 * "Is this actually working?"
 *
 * The coach was good at deciding what to do today and had nothing to say about
 * whether any of it worked. Confusion about results is one of the named reasons
 * people abandon training programs — it is not a motivation problem, it is a
 * feedback problem. Weekly volume and an e1RM list exist, but a user has to go
 * looking for them and interpret them.
 *
 * This turns the data the app already has into one plain sentence the coach can
 * say unprompted: "Your bench is up 15 lbs since you started."
 *
 * Deliberately conservative. A highlight that overstates progress is worse than
 * none — it teaches the user not to trust the coach.
 */

import { db } from './client';
import { sessions, exercisesInSession, sets, variations } from './schema';
import { eq, and, isNotNull, gte } from 'drizzle-orm';
import { e1rm } from './exerciseHistory';

/** Below this, a change is measurement noise rather than progress. */
const MEANINGFUL_GAIN_PCT = 4;
/** Two data points separated by less than this aren't a trend. */
const MIN_DAYS_APART = 10;

export interface ProgressHighlight {
  variationId: string;
  name:        string;
  fromE1rm:    number;
  toE1rm:      number;
  gainLbs:     number;
  gainPct:     number;
  weeksApart:  number;
}

/**
 * The single most impressive genuine gain across everything the user has logged.
 *
 * Compares each lift's FIRST recorded estimated 1RM against its BEST, requiring
 * both a meaningful percentage change and enough elapsed time to be a trend
 * rather than a good day.
 */
export async function getProgressHighlight(
  onlyVariationIds?: string[],
): Promise<ProgressHighlight | null> {
  const rows = await db
    .select({
      variationId: exercisesInSession.variationId,
      name:        variations.name,
      startedAt:   sessions.startedAt,
      weight:      sets.actualWeight,
      reps:        sets.actualReps,
    })
    .from(sets)
    .innerJoin(exercisesInSession, eq(sets.exerciseInSessionId, exercisesInSession.id))
    .innerJoin(sessions, eq(exercisesInSession.sessionId, sessions.id))
    .innerJoin(variations, eq(exercisesInSession.variationId, variations.id))
    .where(and(
      eq(sets.isDone, true),
      isNotNull(sessions.completedAt),
      isNotNull(sets.actualReps),
    ));

  interface Acc {
    name: string;
    firstDate: Date; firstE1rm: number;
    bestDate: Date;  bestE1rm: number;
  }
  const byLift = new Map<string, Acc>();

  for (const r of rows) {
    if (onlyVariationIds && !onlyVariationIds.includes(r.variationId)) continue;
    const est = e1rm(r.weight ?? 0, r.reps ?? 0);
    if (est <= 0) continue;   // bodyweight work can't show a load trend

    const cur = byLift.get(r.variationId);
    if (!cur) {
      byLift.set(r.variationId, {
        name: r.name,
        firstDate: r.startedAt, firstE1rm: est,
        bestDate:  r.startedAt, bestE1rm:  est,
      });
      continue;
    }
    // Earliest session sets the baseline — within a session, take the best set.
    if (r.startedAt < cur.firstDate) { cur.firstDate = r.startedAt; cur.firstE1rm = est; }
    else if (r.startedAt.getTime() === cur.firstDate.getTime() && est > cur.firstE1rm) {
      cur.firstE1rm = est;
    }
    if (est > cur.bestE1rm) { cur.bestE1rm = est; cur.bestDate = r.startedAt; }
  }

  let best: ProgressHighlight | null = null;

  for (const [variationId, a] of byLift) {
    const days = (a.bestDate.getTime() - a.firstDate.getTime()) / 86_400_000;
    if (days < MIN_DAYS_APART) continue;

    const gain = a.bestE1rm - a.firstE1rm;
    const pct  = a.firstE1rm > 0 ? (gain / a.firstE1rm) * 100 : 0;
    if (pct < MEANINGFUL_GAIN_PCT || gain < 2.5) continue;

    const cand: ProgressHighlight = {
      variationId,
      name:       a.name,
      fromE1rm:   Math.round(a.firstE1rm),
      toE1rm:     Math.round(a.bestE1rm),
      gainLbs:    Math.round(gain),
      gainPct:    Math.round(pct),
      weeksApart: Math.max(1, Math.round(days / 7)),
    };
    if (!best || cand.gainPct > best.gainPct) best = cand;
  }

  return best;
}

/**
 * One sentence for the daily card. Null when there is nothing honest to say —
 * silence beats manufactured encouragement.
 */
export function highlightSentence(h: ProgressHighlight | null): string | null {
  if (!h) return null;
  return `${h.name} is up ${h.gainLbs} lbs in ${h.weeksApart} week${h.weeksApart === 1 ? '' : 's'} — ${h.fromE1rm} to ${h.toE1rm} estimated max.`;
}
