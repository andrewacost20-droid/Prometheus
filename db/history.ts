/**
 * Read-only queries for the history screen.
 */

import { db } from './client';
import { sessions, exercisesInSession, sets, variations } from './schema';
import { eq, and, gte, lte, isNotNull } from 'drizzle-orm';

export interface SetSummary {
  id: string;
  orderIndex: number;
  actualWeight: number | null;
  actualReps: number | null;
  plannedWeight: number | null;
  plannedReps: number | null;
  isDone: boolean;
}

export interface ExerciseSummary {
  id: string;
  variationId: string;
  variationName: string;
  orderIndex: number;
  difficultyRating: number | null;
  note: string | null;
  sets: SetSummary[];
}

export interface SessionSummary {
  id: string;
  name: string;
  startedAt: Date | number;
  completedAt: Date | number;
}

export interface SessionDetail extends SessionSummary {
  exercises: ExerciseSummary[];
}

/**
 * Returns all completed sessions that STARTED within [start, end].
 * Using startedAt (not completedAt) ensures a workout is placed on the day
 * it was performed, even if it finished past midnight.
 */
export async function getSessionsInRange(
  start: Date,
  end: Date,
): Promise<SessionSummary[]> {
  const rows = await db
    .select()
    .from(sessions)
    .where(
      and(
        isNotNull(sessions.completedAt),
        gte(sessions.startedAt, start),
        lte(sessions.startedAt, end),
      ),
    );

  return rows
    .filter(r => r.completedAt != null)
    .map(r => ({
      id: r.id,
      name: r.name,
      startedAt: r.startedAt,
      completedAt: r.completedAt!,
    }));
}

/** Returns full detail for a single session: exercises + sets with variation names joined. */
export async function getSessionDetail(sessionId: string): Promise<SessionDetail | null> {
  const sessionRows = await db
    .select()
    .from(sessions)
    .where(eq(sessions.id, sessionId));

  const session = sessionRows[0];
  if (!session || !session.completedAt) return null;

  // Fetch exercises with variation names
  const exRows = await db
    .select({
      id: exercisesInSession.id,
      variationId: exercisesInSession.variationId,
      variationName: variations.name,
      orderIndex: exercisesInSession.orderIndex,
      difficultyRating: exercisesInSession.difficultyRating,
      note: exercisesInSession.note,
    })
    .from(exercisesInSession)
    .innerJoin(variations, eq(exercisesInSession.variationId, variations.id))
    .where(eq(exercisesInSession.sessionId, sessionId));

  exRows.sort((a, b) => a.orderIndex - b.orderIndex);

  // Fetch sets per exercise (one query each — avoids inArray compat issues)
  const exercises: ExerciseSummary[] = await Promise.all(
    exRows.map(async ex => {
      const setRows = await db
        .select()
        .from(sets)
        .where(eq(sets.exerciseInSessionId, ex.id));

      setRows.sort((a, b) => a.orderIndex - b.orderIndex);

      return {
        id: ex.id,
        variationId: ex.variationId,
        variationName: ex.variationName,
        orderIndex: ex.orderIndex,
        difficultyRating: ex.difficultyRating ?? null,
        note: ex.note ?? null,
        sets: setRows.map(s => ({
          id: s.id,
          orderIndex: s.orderIndex,
          actualWeight: s.actualWeight ?? null,
          actualReps: s.actualReps ?? null,
          plannedWeight: s.plannedWeight ?? null,
          plannedReps: s.plannedReps ?? null,
          isDone: s.isDone,
        })),
      };
    }),
  );

  return {
    id: session.id,
    name: session.name,
    startedAt: session.startedAt,
    completedAt: session.completedAt!,
    exercises,
  };
}
