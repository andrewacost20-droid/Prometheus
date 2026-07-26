/**
 * Write operations for an active workout session.
 *
 * All functions are called from WorkoutScreen and operate on the shared `db`
 * client. Each is a single focused write — no batch transactions needed at
 * this stage because the operations are already sequential in the UI.
 */

import { randomUUID } from 'expo-crypto';
import { db } from './client';
import { sessions, exercisesInSession, sets } from './schema';
import { eq } from 'drizzle-orm';

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------

/** Call once when the workout screen mounts. Returns the new session id. */
export async function createSession(name: string, programDayId?: string, startedAt?: Date): Promise<string> {
  const id = randomUUID();
  await db.insert(sessions).values({
    id,
    name,
    startedAt: startedAt ?? new Date(),
    programDayId: programDayId ?? undefined,
  });
  return id;
}

/**
 * Call when the user taps "Finish Workout" or saves a partial session.
 * Pass `completedAt` for backfilled sessions so the duration reflects the
 * actual workout, not the gap between the past date and "now".
 */
export async function completeSession(sessionId: string, completedAt?: Date): Promise<void> {
  await db
    .update(sessions)
    .set({ completedAt: completedAt ?? new Date() })
    .where(eq(sessions.id, sessionId));
}

/**
 * Delete all set rows that were never completed (isDone = false) for a given
 * session. Call before completeSession when saving a partial workout so the
 * history only shows sets the user actually performed.
 */
export async function pruneUndoneSets(sessionId: string): Promise<void> {
  const exRows = await db
    .select({ id: exercisesInSession.id })
    .from(exercisesInSession)
    .where(eq(exercisesInSession.sessionId, sessionId));

  if (exRows.length === 0) return;

  for (const ex of exRows) {
    // Use actualWeight as the completion proxy — done sets always have it written;
    // ghost/planned-only sets never do. Avoids relying on isDone boolean casting.
    const setRows = await db
      .select({ id: sets.id, actualWeight: sets.actualWeight })
      .from(sets)
      .where(eq(sets.exerciseInSessionId, ex.id));

    // Delete sets that were never performed
    for (const s of setRows) {
      if (s.actualWeight == null) {
        await db.delete(sets).where(eq(sets.id, s.id));
      }
    }

    // Delete the exercise row if nothing was actually logged
    const hasActual = setRows.some(s => s.actualWeight != null);
    if (!hasActual) {
      await db.delete(exercisesInSession).where(eq(exercisesInSession.id, ex.id));
    }
  }
}

/**
 * Hard-delete a session and all its children (exercises + sets).
 * The schema uses ON DELETE CASCADE so deleting the session row is enough.
 */
export async function discardSession(sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

// ---------------------------------------------------------------------------
// Exercise-in-session
// ---------------------------------------------------------------------------

/** Call for each exercise when the session is created. Returns the new id. */
export async function createExerciseInSession(
  sessionId: string,
  variationId: string,
  orderIndex: number,
): Promise<string> {
  const id = randomUUID();
  await db.insert(exercisesInSession).values({
    id,
    sessionId,
    variationId,
    orderIndex,
  });
  return id;
}

/** Call when the user confirms the end-of-exercise rating modal. */
export async function saveExerciseRating(
  exerciseInSessionId: string,
  rating: 1 | 2 | 3 | 4 | 5,
  note: string,
): Promise<void> {
  await db
    .update(exercisesInSession)
    .set({ difficultyRating: rating, note: note || null })
    .where(eq(exercisesInSession.id, exerciseInSessionId));
}

// ---------------------------------------------------------------------------
// Sets
// ---------------------------------------------------------------------------

/**
 * Insert a planned set row when the session is created.
 * actualWeight / actualReps start null; isDone starts false.
 */
export async function createPlannedSet(
  exerciseInSessionId: string,
  orderIndex: number,
  plannedWeight: number,
  plannedReps: number,
): Promise<string> {
  const id = randomUUID();
  await db.insert(sets).values({
    id,
    exerciseInSessionId,
    orderIndex,
    plannedWeight,
    plannedReps,
    isDone: false,
    isUnilateral: false,
  });
  return id;
}

/**
 * Call when "Did It" is tapped. Records actual values and marks the set done.
 * actualWeight / actualReps are the resolved values (ghost if not overridden).
 */
export async function completeSet(
  setId: string,
  actualWeight: number,
  actualReps: number,
): Promise<void> {
  await db
    .update(sets)
    .set({ actualWeight, actualReps, isDone: true })
    .where(eq(sets.id, setId));
}

/**
 * Called when a user adds an extra set mid-workout (beyond what was planned).
 * plannedWeight / plannedReps mirror the previous set's values as the ghost.
 */
export async function insertExtraSet(
  exerciseInSessionId: string,
  orderIndex: number,
  plannedWeight: number,
  plannedReps: number,
): Promise<string> {
  return createPlannedSet(exerciseInSessionId, orderIndex, plannedWeight, plannedReps);
}

/** Called when an upcoming (not-yet-done) set is removed by the user. */
export async function deleteSet(setId: string): Promise<void> {
  await db.delete(sets).where(eq(sets.id, setId));
}
