/**
 * Crash recovery — find and rehydrate a workout that was interrupted.
 *
 * A session with no completedAt is either in progress right now or was
 * orphaned when the app died. On launch we look for one, and offer to
 * resume it (rebuilding exactly what was logged) or save/discard it.
 */

import { db } from './client';
import { sessions, exercisesInSession, sets, variations, movements, programExercises } from './schema';
import { eq, isNull, desc, and } from 'drizzle-orm';
import { MUSCLE_LABEL, MUSCLE_COLOR, inferEquipment, type WorkoutPlan, type PlanExercise } from './program';

export interface OrphanSession {
  sessionId:    string;
  name:         string;
  startedAt:    Date;
  programDayId: string | null;
  loggedSets:   number;
}

/** The most recent unfinished session, if any (and if it logged anything). */
export async function findUnfinishedSession(): Promise<OrphanSession | null> {
  const rows = await db
    .select({
      id:           sessions.id,
      name:         sessions.name,
      startedAt:    sessions.startedAt,
      programDayId: sessions.programDayId,
    })
    .from(sessions)
    .where(isNull(sessions.completedAt))
    .orderBy(desc(sessions.startedAt))
    .limit(1);

  const s = rows[0];
  if (!s) return null;

  // Count sets that were actually performed
  const exRows = await db
    .select({ id: exercisesInSession.id })
    .from(exercisesInSession)
    .where(eq(exercisesInSession.sessionId, s.id));

  let logged = 0;
  for (const ex of exRows) {
    const setRows = await db
      .select({ w: sets.actualWeight })
      .from(sets)
      .where(eq(sets.exerciseInSessionId, ex.id));
    logged += setRows.filter(r => r.w != null).length;
  }

  return {
    sessionId:    s.id,
    name:         s.name,
    startedAt:    s.startedAt instanceof Date ? s.startedAt : new Date(Number(s.startedAt)),
    programDayId: s.programDayId ?? null,
    loggedSets:   logged,
  };
}

export interface ResumeSet {
  id: string; orderIndex: number;
  plannedWeight: number; plannedReps: number;
  actualWeight: number | null; actualReps: number | null;
}

export interface ResumeExercise {
  exerciseInSessionId: string;
  variationId: string;
  name:        string;
  muscleGroup: string;
  muscleColor: string;
  movementId:  string;
  isCompound:  boolean;
  isBilateral: boolean;
  equipment:   string | null;
  repRangeMin: number;
  repRangeMax: number;
  restSeconds: number;
  orderIndex:  number;
  rating:      number | null;
  note:        string | null;
  sets:        ResumeSet[];
}

export interface ResumeData {
  sessionId:    string;
  sessionName:  string;
  programDayId: string | null;
  startedAt:    Date;
  exercises:    ResumeExercise[];
}

/** Rebuild the exact state of an interrupted session from the database. */
export async function loadSessionForResume(sessionId: string): Promise<ResumeData | null> {
  const sRows = await db
    .select({
      name: sessions.name, startedAt: sessions.startedAt, programDayId: sessions.programDayId,
    })
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .limit(1);
  if (sRows.length === 0) return null;

  const exRows = await db
    .select({
      id:          exercisesInSession.id,
      variationId: exercisesInSession.variationId,
      name:        variations.name,
      equipment:   variations.equipment,
      isBilateral: variations.isBilateral,
      movementId:  variations.movementId,
      isCompound:  movements.isCompound,
      orderIndex:  exercisesInSession.orderIndex,
      rating:      exercisesInSession.difficultyRating,
      note:        exercisesInSession.note,
    })
    .from(exercisesInSession)
    .innerJoin(variations, eq(exercisesInSession.variationId, variations.id))
    .innerJoin(movements, eq(variations.movementId, movements.id))
    .where(eq(exercisesInSession.sessionId, sessionId));

  exRows.sort((a, b) => a.orderIndex - b.orderIndex);

  const exercises: ResumeExercise[] = [];
  for (const ex of exRows) {
    const setRows = await db
      .select({
        id: sets.id, orderIndex: sets.orderIndex,
        plannedWeight: sets.plannedWeight, plannedReps: sets.plannedReps,
        actualWeight: sets.actualWeight, actualReps: sets.actualReps,
      })
      .from(sets)
      .where(eq(sets.exerciseInSessionId, ex.id));
    setRows.sort((a, b) => a.orderIndex - b.orderIndex);

    // Rep range + rest come from the program row when this is a program session
    let repRangeMin = 8, repRangeMax = 12, restSeconds = 90;
    const progDayId = sRows[0].programDayId;
    if (progDayId) {
      const pRows = await db
        .select({
          min: programExercises.repRangeMin,
          max: programExercises.repRangeMax,
          rest: programExercises.restSeconds,
        })
        .from(programExercises)
        .where(and(
          eq(programExercises.programDayId, progDayId),
          eq(programExercises.orderIndex, ex.orderIndex),
        ))
        .limit(1);
      if (pRows[0]) {
        repRangeMin = pRows[0].min; repRangeMax = pRows[0].max; restSeconds = pRows[0].rest;
      }
    }

    exercises.push({
      exerciseInSessionId: ex.id,
      variationId: ex.variationId,
      name:        ex.name,
      muscleGroup: MUSCLE_LABEL[ex.movementId] ?? 'MUSCLE',
      muscleColor: MUSCLE_COLOR[ex.movementId] ?? '#888888',
      movementId:  ex.movementId,
      isCompound:  !!ex.isCompound,
      isBilateral: !!ex.isBilateral,
      equipment:   ex.equipment ?? inferEquipment(ex.name),
      repRangeMin, repRangeMax, restSeconds,
      orderIndex:  ex.orderIndex,
      rating:      ex.rating ?? null,
      note:        ex.note ?? null,
      sets: setRows.map(r => ({
        id: r.id, orderIndex: r.orderIndex,
        plannedWeight: r.plannedWeight ?? 0, plannedReps: r.plannedReps ?? repRangeMin,
        actualWeight: r.actualWeight ?? null, actualReps: r.actualReps ?? null,
      })),
    });
  }

  return {
    sessionId,
    sessionName:  sRows[0].name,
    programDayId: sRows[0].programDayId ?? null,
    startedAt:    sRows[0].startedAt instanceof Date ? sRows[0].startedAt : new Date(Number(sRows[0].startedAt)),
    exercises,
  };
}
