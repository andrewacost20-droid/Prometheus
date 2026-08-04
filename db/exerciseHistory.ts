/**
 * Per-exercise history.
 *
 * The app could tell you what to do next but never what you had already done
 * with a given lift. Weekly volume and a top-6 strength trend were the only
 * views, so there was no way to answer "what did I bench two months ago?" —
 * which every competing app answers in one tap.
 *
 * Everything here reads permanent tables (sessions, exercises_in_session, sets)
 * so history survives program regeneration, deloads, and exercise swaps.
 */

import { db } from './client';
import { sessions, exercisesInSession, sets, variations, movements } from './schema';
import { eq, and, isNotNull, desc, sql } from 'drizzle-orm';

/** Epley, matching db/progression.ts. Reps capped at 15 — the formula degrades. */
export function e1rm(weight: number, reps: number): number {
  if (weight <= 0 || reps <= 0) return 0;
  return weight * (1 + Math.min(reps, 15) / 30);
}

export interface HistorySet {
  weight: number;
  reps:   number;
}

export interface HistorySession {
  sessionId:   string;
  sessionName: string;
  date:        Date;
  sets:        HistorySet[];
  /** Heaviest single set, by estimated 1RM. */
  topSet:      HistorySet | null;
  e1rm:        number;
  volume:      number;    // sum of weight x reps
  rating:      number | null;
  note:        string | null;
}

export interface ExerciseHistory {
  variationId: string;
  name:        string;
  muscle:      string;
  equipment:   string | null;
  sessions:    HistorySession[];   // newest first
  /** All-time best by estimated 1RM. */
  bestE1rm:    number;
  bestSet:     HistorySet | null;
  bestSetDate: Date | null;
  totalSets:   number;
  firstDate:   Date | null;
}

/**
 * Full logged history for one exercise, newest session first.
 *
 * Only completed sets with real numbers count. A planned-but-not-done set is
 * not history; including them would inflate volume and invent PRs.
 */
export async function getExerciseHistory(variationId: string): Promise<ExerciseHistory | null> {
  const meta = await db
    .select({
      name:      variations.name,
      equipment: variations.equipment,
      muscle:    movements.primaryMuscle,
    })
    .from(variations)
    .innerJoin(movements, eq(variations.movementId, movements.id))
    .where(eq(variations.id, variationId))
    .limit(1);

  if (meta.length === 0) return null;

  const rows = await db
    .select({
      sessionId:   sessions.id,
      sessionName: sessions.name,
      startedAt:   sessions.startedAt,
      rating:      exercisesInSession.difficultyRating,
      note:        exercisesInSession.note,
      weight:      sets.actualWeight,
      reps:        sets.actualReps,
      isWarmup:    sets.plannedWeight,   // warm-ups are UI-only; see note below
      orderIndex:  sets.orderIndex,
    })
    .from(sets)
    .innerJoin(exercisesInSession, eq(sets.exerciseInSessionId, exercisesInSession.id))
    .innerJoin(sessions, eq(exercisesInSession.sessionId, sessions.id))
    .where(and(
      eq(exercisesInSession.variationId, variationId),
      eq(sets.isDone, true),
      isNotNull(sessions.completedAt),
      isNotNull(sets.actualReps),
    ))
    .orderBy(desc(sessions.startedAt), sets.orderIndex);

  // Group by session
  const bySession = new Map<string, HistorySession>();
  for (const r of rows) {
    const reps = r.reps ?? 0;
    const weight = r.weight ?? 0;
    if (reps <= 0) continue;

    if (!bySession.has(r.sessionId)) {
      bySession.set(r.sessionId, {
        sessionId:   r.sessionId,
        sessionName: r.sessionName,
        date:        r.startedAt,
        sets:        [],
        topSet:      null,
        e1rm:        0,
        volume:      0,
        rating:      r.rating ?? null,
        note:        r.note ?? null,
      });
    }
    const s = bySession.get(r.sessionId)!;
    s.sets.push({ weight, reps });
    s.volume += weight * reps;

    const est = e1rm(weight, reps);
    if (est > s.e1rm) { s.e1rm = est; s.topSet = { weight, reps }; }
  }

  const sessionList = [...bySession.values()];

  let bestE1rm = 0;
  let bestSet: HistorySet | null = null;
  let bestSetDate: Date | null = null;
  let totalSets = 0;

  for (const s of sessionList) {
    totalSets += s.sets.length;
    if (s.e1rm > bestE1rm) { bestE1rm = s.e1rm; bestSet = s.topSet; bestSetDate = s.date; }
  }

  return {
    variationId,
    name:      meta[0].name,
    muscle:    meta[0].muscle ?? '',
    equipment: meta[0].equipment ?? null,
    sessions:  sessionList,
    bestE1rm,
    bestSet,
    bestSetDate,
    totalSets,
    firstDate: sessionList.length > 0 ? sessionList[sessionList.length - 1].date : null,
  };
}

export interface LoggedExercise {
  variationId: string;
  name:        string;
  muscle:      string;
  lastDate:    Date;
  sessionCount: number;
  bestE1rm:    number;
}

/**
 * Every exercise the user has actually logged, most recent first — the entry
 * point for browsing your own history rather than the whole library.
 */
export async function getLoggedExercises(): Promise<LoggedExercise[]> {
  const rows = await db
    .select({
      variationId: exercisesInSession.variationId,
      name:        variations.name,
      muscle:      movements.primaryMuscle,
      startedAt:   sessions.startedAt,
      sessionId:   sessions.id,
      weight:      sets.actualWeight,
      reps:        sets.actualReps,
    })
    .from(sets)
    .innerJoin(exercisesInSession, eq(sets.exerciseInSessionId, exercisesInSession.id))
    .innerJoin(sessions, eq(exercisesInSession.sessionId, sessions.id))
    .innerJoin(variations, eq(exercisesInSession.variationId, variations.id))
    .innerJoin(movements, eq(variations.movementId, movements.id))
    .where(and(
      eq(sets.isDone, true),
      isNotNull(sessions.completedAt),
      isNotNull(sets.actualReps),
    ));

  const agg = new Map<string, LoggedExercise & { sessionIds: Set<string> }>();
  for (const r of rows) {
    const key = r.variationId;
    if (!agg.has(key)) {
      agg.set(key, {
        variationId: key,
        name:        r.name,
        muscle:      r.muscle ?? '',
        lastDate:    r.startedAt,
        sessionCount: 0,
        bestE1rm:    0,
        sessionIds:  new Set(),
      });
    }
    const a = agg.get(key)!;
    a.sessionIds.add(r.sessionId);
    if (r.startedAt > a.lastDate) a.lastDate = r.startedAt;
    const est = e1rm(r.weight ?? 0, r.reps ?? 0);
    if (est > a.bestE1rm) a.bestE1rm = est;
  }

  return [...agg.values()]
    .map(({ sessionIds, ...rest }) => ({ ...rest, sessionCount: sessionIds.size }))
    .sort((a, b) => b.lastDate.getTime() - a.lastDate.getTime());
}
