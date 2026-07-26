/**
 * TypeScript types for the Virgo Papi Training System.
 *
 * These are the runtime shapes used throughout the app.
 * Drizzle's `InferSelectModel` can derive these directly from schema.ts,
 * but they're written out here explicitly so the data model is readable
 * without knowing Drizzle's API.
 */

import type { MuscleGroup, MovementPattern, SplitType, Goal, Experience, Equipment } from "./schema";

// Re-export enums so consumers import from one place
export type { MuscleGroup, MovementPattern, SplitType, Goal, Experience, Equipment };
// MuscleGroup values: chest | back | shoulders | biceps | triceps | forearms | traps |
//                     abs | glutes | quads | hamstrings | calves | full_body

// ---------------------------------------------------------------------------
// Exercise Library
// ---------------------------------------------------------------------------

export interface Movement {
  id: string;
  name: string;
  pattern: MovementPattern;
  primaryMuscle: MuscleGroup;
  secondaryMuscles: MuscleGroup[];
  isCompound: boolean;
  defaultBilateral: boolean;
  wgerCategoryId?: number;
}

export interface Variation {
  id: string;
  movementId: string;
  name: string;
  isCustom: boolean;
  isBilateral: boolean;
  repRangeMin: number;
  repRangeMax: number;
  // Stored from source data at import time; null for custom exercises (falls back to inference)
  equipment?: string | null;
  photoUri?: string;
  wgerExerciseId?: number;
}

/** Variation with its parent movement attached — used in most UI contexts. */
export interface VariationWithMovement extends Variation {
  movement: Movement;
}

// ---------------------------------------------------------------------------
// Program (disposable)
// ---------------------------------------------------------------------------

export interface Program {
  id: string;
  name: string;
  daysPerWeek: number;
  splitType: SplitType;
  goal: Goal;
  experience: Experience;
  equipment: Equipment;
  createdAt: Date;
  endedAt?: Date;
}

export interface ProgramDay {
  id: string;
  programId: string;
  name: string;                 // e.g. "Upper A", "Push"
  dayIndex: number;             // 0-based
}

export interface ProgramExercise {
  id: string;
  programDayId: string;
  variationId: string;
  orderIndex: number;
  plannedSets: number;
  repRangeMin: number;
  repRangeMax: number;
  restSeconds: number;
}

/** Full program tree — used when rendering or handing to the generator. */
export interface ProgramWithDays extends Program {
  days: Array<ProgramDay & { exercises: Array<ProgramExercise & { variation: VariationWithMovement }> }>;
}

// ---------------------------------------------------------------------------
// Session (permanent)
// ---------------------------------------------------------------------------

export interface Session {
  id: string;
  programDayId?: string;
  name: string;
  startedAt: Date;
  completedAt?: Date;
}

export interface ExerciseInSession {
  id: string;
  sessionId: string;
  variationId: string;
  orderIndex: number;
  difficultyRating?: 1 | 2 | 3 | 4 | 5;
  note?: string;
  swappedFromVariationId?: string;
}

// ---------------------------------------------------------------------------
// Set — the keystone entity
// ---------------------------------------------------------------------------

export interface Set {
  id: string;
  exerciseInSessionId: string;
  orderIndex: number;

  // Ghost (coach prescription — shown grayed out)
  plannedWeight?: number;
  plannedReps?: number;

  // Actual (user entry)
  actualWeight?: number;
  actualReps?: number;

  isDone: boolean;

  // Unilateral — only populated when ExerciseInSession.variation.isBilateral === false
  isUnilateral: boolean;
  leftWeight?: number;
  leftReps?: number;
  rightWeight?: number;
  rightReps?: number;
}

// ---------------------------------------------------------------------------
// Derived / computed shapes (never stored)
// ---------------------------------------------------------------------------

/** Computed stats for the live session stats bar. */
export interface SessionStats {
  elapsedSeconds: number;
  totalVolume: number;          // sum of (weight × reps) for all done sets
  totalReps: number;
}

/**
 * The delta between ghost and actual for a single set.
 * This is the coach's primary signal — computed at read time, never stored.
 */
export interface SetDelta {
  setId: string;
  weightDelta?: number;         // actual - planned (positive = exceeded, negative = fell short)
  repsDelta?: number;
}

/**
 * Everything the coach needs to evaluate one exercise for the week.
 * Built by the coach service from raw set history.
 */
export interface CoachExerciseInput {
  variationId: string;
  variation: VariationWithMovement;
  sets: Set[];
  difficultyRating?: 1 | 2 | 3 | 4 | 5;
  note?: string;
  sessionDate: Date;
}

/**
 * The coach's output for one exercise — what goes into next week's ghost.
 * Deterministic rule engine produces this; AI layer annotates the reasoning.
 */
export interface CoachRecommendation {
  variationId: string;
  nextWeight?: number;          // undefined = no change
  nextReps?: number;            // undefined = no change
  action: "progress" | "hold_push_reps" | "hold_watch" | "back_off" | "deload";
  reasoning: string;            // plain-language explanation (AI-generated)
}
