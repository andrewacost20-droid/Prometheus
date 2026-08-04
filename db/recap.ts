/**
 * Weekly recap data — computed when the user completes their last planned
 * session of the calendar week (Sun-Sat, same definition as the home screen).
 */

import { db } from './client';
import { sessions, exercisesInSession, sets, variations } from './schema';
import { eq, isNotNull } from 'drizzle-orm';

export interface LiftDelta {
  name: string;
  fromE1RM: number;  // best before this week
  toE1RM: number;    // best within this week
}

export interface WeeklyRecapData {
  sessionsThisWeek: number;
  volumeThisWeek: number;
  volumePrevWeek: number;
  improved: LiftDelta[];   // lifts whose e1RM beat their all-time pre-week best
  heldSteady: string[];    // lifts trained this week with no e1RM change
}

function epley(w: number, r: number): number {
  return w * (1 + Math.min(r, 15) / 30);
}

function weekStartMs(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  return d.getTime();
}

export async function getWeeklyRecapData(): Promise<WeeklyRecapData> {
  const rows = await db
    .select({
      startedAt:   sessions.startedAt,
      variationId: exercisesInSession.variationId,
      name:        variations.name,
      weight:      sets.actualWeight,
      reps:        sets.actualReps,
    })
    .from(sets)
    .innerJoin(exercisesInSession, eq(sets.exerciseInSessionId, exercisesInSession.id))
    .innerJoin(sessions, eq(exercisesInSession.sessionId, sessions.id))
    .innerJoin(variations, eq(exercisesInSession.variationId, variations.id))
    .where(isNotNull(sessions.completedAt));

  const WEEK = 7 * 86_400_000;
  const thisWeek = weekStartMs(Date.now());
  const prevWeek = thisWeek - WEEK;

  let volumeThisWeek = 0, volumePrevWeek = 0;
  const daysThisWeek = new Set<number>();
  const bestBefore = new Map<string, number>();
  const bestThisWeek = new Map<string, { name: string; e1: number }>();

  for (const r of rows) {
    if (r.weight == null || r.reps == null) continue;
    const t = r.startedAt instanceof Date ? r.startedAt.getTime() : Number(r.startedAt);
    const vol = r.weight * r.reps;
    if (t >= thisWeek) {
      volumeThisWeek += vol;
      daysThisWeek.add(Math.floor(t / 86_400_000));
      if (r.weight > 0) {
        const e1 = epley(r.weight, r.reps);
        const cur = bestThisWeek.get(r.variationId);
        if (!cur || e1 > cur.e1) bestThisWeek.set(r.variationId, { name: r.name, e1 });
      }
    } else {
      if (t >= prevWeek) volumePrevWeek += vol;
      if (r.weight > 0) {
        const e1 = epley(r.weight, r.reps);
        if (e1 > (bestBefore.get(r.variationId) ?? 0)) bestBefore.set(r.variationId, e1);
      }
    }
  }

  const improved: LiftDelta[] = [];
  const heldSteady: string[] = [];
  for (const [vid, { name, e1 }] of bestThisWeek) {
    const before = bestBefore.get(vid) ?? 0;
    if (before > 0 && e1 > before + 0.5) {
      improved.push({ name, fromE1RM: Math.round(before), toE1RM: Math.round(e1) });
    } else if (before > 0) {
      heldSteady.push(name);
    }
  }
  improved.sort((a, b) => (b.toE1RM - b.fromE1RM) - (a.toE1RM - a.fromE1RM));

  return {
    sessionsThisWeek: daysThisWeek.size,
    volumeThisWeek:   Math.round(volumeThisWeek),
    volumePrevWeek:   Math.round(volumePrevWeek),
    improved:         improved.slice(0, 4),
    heldSteady:       heldSteady.slice(0, 4),
  };
}

/** Template recap — used directly, or as the LLM fallback. */
export function buildRecapFallback(
  d: WeeklyRecapData,
  targetDays: number | null,
  /** Long-arc progress sentence — the "is this working?" answer. */
  progressNote?: string | null,
  /** What the coming week holds, so the recap ends looking forward. */
  nextUp?: string | null,
): string {
  const parts: string[] = [];
  parts.push(`Week complete: ${d.sessionsThisWeek}${targetDays ? ` of ${targetDays}` : ''} sessions, ${d.volumeThisWeek.toLocaleString()} lbs moved.`);
  if (d.volumePrevWeek > 0) {
    const pct = Math.round(((d.volumeThisWeek - d.volumePrevWeek) / d.volumePrevWeek) * 100);
    if (pct >= 3)       parts.push(`That's ${pct}% more than last week.`);
    else if (pct <= -3) parts.push(`${Math.abs(pct)}% lighter than last week — sometimes that's the right call.`);
  }
  if (d.improved.length > 0) {
    const top = d.improved[0];
    parts.push(`Strength moved: ${top.name} ${top.fromE1RM}→${top.toE1RM} e1RM${d.improved.length > 1 ? ` (+${d.improved.length - 1} more lift${d.improved.length > 2 ? 's' : ''})` : ''}.`);
  }
  // The long arc matters more than the week. A single week of volume tells the
  // user almost nothing; "your bench is up 15 lbs since March" is the thing that
  // makes the whole exercise feel worth continuing.
  if (progressNote) parts.push(progressNote);

  parts.push(nextUp
    ? `Next week: ${nextUp}`
    : 'Rest up — next week builds on this one.');
  return parts.join(' ');
}
