/**
 * Write operations for editing an already-saved session.
 * All changes go to the same session/exercise/set rows — nothing is duplicated.
 */

import { randomUUID } from 'expo-crypto';
import { db } from './client';
import { sessions, exercisesInSession, sets, variations, movements } from './schema';
import { eq } from 'drizzle-orm';

// ---------------------------------------------------------------------------
// Sets
// ---------------------------------------------------------------------------

/** Overwrite the actual weight + reps on an existing set. */
export async function updateSetActuals(
  setId: string,
  actualWeight: number,
  actualReps: number,
): Promise<void> {
  await db
    .update(sets)
    .set({ actualWeight, actualReps, isDone: true })
    .where(eq(sets.id, setId));
}

/** Append a new completed set to an exercise. Returns the new set id. */
export async function addSetToExercise(
  exerciseInSessionId: string,
  orderIndex: number,
  actualWeight: number,
  actualReps: number,
): Promise<string> {
  const id = randomUUID();
  await db.insert(sets).values({
    id,
    exerciseInSessionId,
    orderIndex,
    plannedWeight: actualWeight,
    plannedReps: actualReps,
    actualWeight,
    actualReps,
    isDone: true,
    isUnilateral: false,
  });
  return id;
}

/** Delete a set row. */
export async function removeSet(setId: string): Promise<void> {
  await db.delete(sets).where(eq(sets.id, setId));
}

// ---------------------------------------------------------------------------
// Exercises
// ---------------------------------------------------------------------------

/**
 * Add a new exercise slot to an existing session and seed it with one set.
 * Returns the new exerciseInSessionId and the seed setId.
 */
export async function addExerciseToSession(
  sessionId: string,
  variationId: string,
  orderIndex: number,
): Promise<{ exerciseId: string; setId: string }> {
  const exerciseId = randomUUID();
  await db.insert(exercisesInSession).values({
    id: exerciseId,
    sessionId,
    variationId,
    orderIndex,
  });

  const setId = randomUUID();
  await db.insert(sets).values({
    id: setId,
    exerciseInSessionId: exerciseId,
    orderIndex: 0,
    plannedWeight: 0,
    plannedReps: 0,
    actualWeight: 0,
    actualReps: 0,
    isDone: true,
    isUnilateral: false,
  });

  return { exerciseId, setId };
}

/** Remove an exercise and all its sets (CASCADE handles sets). */
export async function removeExerciseFromSession(exerciseInSessionId: string): Promise<void> {
  await db.delete(exercisesInSession).where(eq(exercisesInSession.id, exerciseInSessionId));
}

// ---------------------------------------------------------------------------
// Library search (for the exercise picker)
// ---------------------------------------------------------------------------

export interface VariationOption {
  id: string;
  name: string;
  primaryMuscle: string;
}

/** Load all variations joined with their movement's primaryMuscle. */
export async function getAllVariations(): Promise<VariationOption[]> {
  const rows = await db
    .select({
      id: variations.id,
      name: variations.name,
      primaryMuscle: movements.primaryMuscle,
    })
    .from(variations)
    .innerJoin(movements, eq(variations.movementId, movements.id))
    .orderBy(variations.name);

  return rows.map(r => ({
    id: r.id,
    name: r.name,
    primaryMuscle: r.primaryMuscle,
  }));
}
