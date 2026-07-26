/**
 * Drizzle ORM schema for Prometheus — the AI training system
 *
 * Stack: Expo + expo-sqlite + Drizzle ORM
 * Strategy: local-first SQLite; uuid PKs make cloud sync addable later without collisions.
 *
 * Seeding: Movement and Variation tiers are seeded from the wger REST API
 * (https://wger.de/api/v2/). wger exercise IDs are stored for traceability.
 */

import { int, real, text, sqliteTable, index } from "drizzle-orm/sqlite-core";

// ---------------------------------------------------------------------------
// Enums (stored as TEXT in SQLite)
// ---------------------------------------------------------------------------

export type MuscleGroup =
  | "chest"
  | "back"
  | "shoulders"
  | "biceps"
  | "triceps"
  | "forearms"
  | "traps"
  | "abs"
  | "glutes"
  | "quads"
  | "hamstrings"
  | "calves"
  | "full_body";

export type MovementPattern =
  | "horizontal_push"  // bench, push-up
  | "horizontal_pull"  // row
  | "vertical_push"    // overhead press
  | "vertical_pull"    // pulldown, pull-up
  | "squat"            // squat pattern
  | "hip_hinge"        // deadlift, RDL, hip thrust
  | "lunge"            // split squat, lunge, step-up
  | "carry"            // farmer's walk
  | "rotation"         // cable woodchop, landmine
  | "isolation"        // curl, lateral raise, leg extension
  | "core";            // plank, crunch

export type SplitType =
  | "full_body"
  | "upper_lower"
  | "push_pull_legs"
  | "ppl_ul_hybrid"
  | "bro_split";

export type Goal = "hypertrophy" | "strength" | "fat_loss" | "general";

export type Experience = "beginner" | "intermediate" | "advanced";

export type Equipment =
  | "commercial_gym"
  | "home_gym_basic"   // dumbbells + bench
  | "home_gym_full"    // barbell, rack, cables
  | "bodyweight";

// ---------------------------------------------------------------------------
// TIER 1 — Movement
// ---------------------------------------------------------------------------

export const movements = sqliteTable("movements", {
  id:             text("id").primaryKey(),               // uuid
  name:           text("name").notNull(),                // e.g. "Horizontal Pull"
  pattern:        text("pattern").notNull(),             // MovementPattern
  primaryMuscle:  text("primary_muscle").notNull(),      // MuscleGroup
  // Comma-separated MuscleGroup list — SQLite has no array type.
  // Kept simple; parse/serialize at the repo layer.
  secondaryMuscles: text("secondary_muscles").notNull().default(""),
  isCompound:     int("is_compound", { mode: "boolean" }).notNull(),
  // Default bilateral flag for variations that inherit from this movement.
  defaultBilateral: int("default_bilateral", { mode: "boolean" }).notNull().default(true),
  wgerCategoryId: int("wger_category_id"),               // traceability only
});

// ---------------------------------------------------------------------------
// TIER 2 — Variation
// ---------------------------------------------------------------------------

export const variations = sqliteTable("variations", {
  id:           text("id").primaryKey(),                 // uuid
  movementId:   text("movement_id").notNull().references(() => movements.id),
  name:         text("name").notNull(),                  // e.g. "Lat Pulldown Machine"
  isCustom:     int("is_custom", { mode: "boolean" }).notNull().default(false),
  // Overrides movement default when the exercise is always unilateral (e.g. DB curl)
  isBilateral:  int("is_bilateral", { mode: "boolean" }).notNull().default(true),
  // Per-exercise rep range (seeded from compound/isolation heuristic, user-editable)
  repRangeMin:  int("rep_range_min").notNull().default(8),
  repRangeMax:  int("rep_range_max").notNull().default(12),
  // Equipment type — populated from source data at seed time; null for custom exercises
  equipment:    text("equipment"),
  // For custom user-added variations
  photoUri:     text("photo_uri"),
  // Traceability — null for custom variations
  wgerExerciseId: int("wger_exercise_id"),
}, (t) => ({
  movementIdx: index("variation_movement_idx").on(t.movementId),
}));

// ---------------------------------------------------------------------------
// Program (disposable container; never owns history)
// ---------------------------------------------------------------------------

export const programs = sqliteTable("programs", {
  id:          text("id").primaryKey(),
  name:        text("name").notNull(),
  daysPerWeek: int("days_per_week").notNull(),
  splitType:   text("split_type").notNull(),             // SplitType
  goal:        text("goal").notNull(),                   // Goal
  experience:  text("experience").notNull(),             // Experience
  equipment:   text("equipment").notNull(),              // Equipment
  createdAt:   int("created_at", { mode: "timestamp" }).notNull(),
  endedAt:     int("ended_at", { mode: "timestamp" }),   // null = active
});

// One named day within a program (e.g. "Upper A", "Push")
export const programDays = sqliteTable("program_days", {
  id:        text("id").primaryKey(),
  programId: text("program_id").notNull().references(() => programs.id, { onDelete: "cascade" }),
  name:      text("name").notNull(),
  dayIndex:  int("day_index").notNull(),                 // 0-based order within the week
}, (t) => ({
  programIdx: index("program_day_program_idx").on(t.programId),
}));

// Planned exercise within a program day
export const programExercises = sqliteTable("program_exercises", {
  id:           text("id").primaryKey(),
  programDayId: text("program_day_id").notNull().references(() => programDays.id, { onDelete: "cascade" }),
  variationId:  text("variation_id").notNull().references(() => variations.id),
  orderIndex:   int("order_index").notNull(),
  plannedSets:  int("planned_sets").notNull().default(3),
  repRangeMin:  int("rep_range_min").notNull(),          // copied from variation at time of program creation
  repRangeMax:  int("rep_range_max").notNull(),
  restSeconds:  int("rest_seconds").notNull().default(120),
}, (t) => ({
  dayIdx: index("program_exercise_day_idx").on(t.programDayId),
}));

// ---------------------------------------------------------------------------
// Session (permanent)
// ---------------------------------------------------------------------------

export const sessions = sqliteTable("sessions", {
  id:           text("id").primaryKey(),
  // Nullable — allows ad-hoc sessions outside a program
  programDayId: text("program_day_id").references(() => programDays.id),
  name:         text("name").notNull(),                  // e.g. "Upper A — Mon Jun 16"
  startedAt:    int("started_at", { mode: "timestamp" }).notNull(),
  completedAt:  int("completed_at", { mode: "timestamp" }),
});

// One exercise slot within a session (permanent)
export const exercisesInSession = sqliteTable("exercises_in_session", {
  id:                    text("id").primaryKey(),
  sessionId:             text("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  variationId:           text("variation_id").notNull().references(() => variations.id),
  orderIndex:            int("order_index").notNull(),
  difficultyRating:      int("difficulty_rating"),       // 1–5, set at end-of-exercise
  note:                  text("note"),
  // If this slot was swapped mid-session, record the original
  swappedFromVariationId: text("swapped_from_variation_id").references(() => variations.id),
}, (t) => ({
  sessionIdx:   index("eis_session_idx").on(t.sessionId),
  variationIdx: index("eis_variation_idx").on(t.variationId),
}));

// ---------------------------------------------------------------------------
// User profile — single row (id = 1), stores coach onboarding answers
// ---------------------------------------------------------------------------

export type SplitPreference =
  | "upper_lower"
  | "push_pull_legs"
  | "full_body"
  | "coach_decides";

export const userProfile = sqliteTable("user_profile", {
  id:              int("id").primaryKey(),            // always 1
  daysPerWeek:     int("days_per_week"),
  splitType:       text("split_type"),               // SplitPreference
  goal:            text("goal"),                     // Goal
  experience:      text("experience"),               // Experience
  equipment:       text("equipment"),                // Equipment (preset bucket)
  trainingDays:    text("training_days"),            // comma-separated day indices e.g. "1,3,5" (0=Sun)
  activeProgramId: text("active_program_id"),        // FK to programs.id
  // --- Intake v2 ---
  equipmentItems:  text("equipment_items"),          // comma-separated item ids (see db/equipmentCatalog.ts)
  injuries:        text("injuries"),                 // comma-separated body areas e.g. "shoulder,knee"
  sessionMinutes:  int("session_minutes"),           // time budget per session
  baselineSquat:   real("baseline_squat"),           // rough working weights (lbs) to seed ghost weights
  baselineBench:   real("baseline_bench"),
  baselineDeadlift: real("baseline_deadlift"),
  barWeight:       real("bar_weight"),               // user's barbell weight for plate math (null = 45)
  age:             int("age"),                       // optional — 55+ gets longer rests
  sex:             text("sex"),                      // optional: male | female | '' (prefer not to say)
  bodyweight:      real("bodyweight"),               // optional, lbs
  createdAt:       int("created_at",  { mode: "timestamp" }),
  updatedAt:       int("updated_at",  { mode: "timestamp" }),
});

// ---------------------------------------------------------------------------
// Set — the keystone entity (permanent)
// ---------------------------------------------------------------------------

export const sets = sqliteTable("sets", {
  id:                  text("id").primaryKey(),
  exerciseInSessionId: text("exercise_in_session_id").notNull().references(() => exercisesInSession.id, { onDelete: "cascade" }),
  orderIndex:          int("order_index").notNull(),

  // --- Ghost (coach prescription) ---
  plannedWeight:       real("planned_weight"),           // null before coach runs
  plannedReps:         int("planned_reps"),

  // --- Actual (what the user entered) ---
  actualWeight:        real("actual_weight"),
  actualReps:          int("actual_reps"),

  isDone:              int("is_done", { mode: "boolean" }).notNull().default(false),

  // --- Unilateral fields (populated only when variation.isBilateral = false) ---
  isUnilateral:        int("is_unilateral", { mode: "boolean" }).notNull().default(false),
  leftWeight:          real("left_weight"),
  leftReps:            int("left_reps"),
  rightWeight:         real("right_weight"),
  rightReps:           int("right_reps"),
}, (t) => ({
  eisIdx: index("set_eis_idx").on(t.exerciseInSessionId),
}));
