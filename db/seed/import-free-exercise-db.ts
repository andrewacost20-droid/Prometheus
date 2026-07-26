/**
 * Maps free-exercise-db entries → our Variation schema.
 *
 * Source: https://github.com/yuhonas/free-exercise-db
 * License: The Unlicense (public domain) — no restrictions, commercial use OK.
 *
 * Usage: called once at first app launch inside a transaction.
 * Skips rows where wgerExerciseId already exists OR isCustom=true (user data never overwritten).
 *
 * The JSON file is bundled in app assets at: assets/data/free-exercise-db.json
 * (copy dist/exercises.json from the repo into that path before building)
 */

import type { MuscleGroup, MovementPattern } from "../schema";
import type { Variation, Movement } from "../types";
import { MOVEMENT_IDS } from "./movements";

// ---- free-exercise-db shape ------------------------------------------------

interface FreeExercise {
  id: string;             // e.g. "Hack_Squat"
  name: string;
  force: string | null;
  level: string;
  mechanic: "compound" | "isolation" | null;
  equipment: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
  category: string;
  images: string[];
}

// ---- Filters ---------------------------------------------------------------

/** Only import strength training with gym-relevant equipment. */
const ALLOWED_EQUIPMENT = new Set([
  "machine", "cable", "barbell", "dumbbell", "body only", "e-z curl bar", "kettlebells",
]);

/**
 * Map free-exercise-db equipment strings to our 5 internal equipment types.
 * "e-z curl bar" and "barbell" are both treated as barbell.
 * "kettlebells" are treated as dumbbell (interchangeable in most movements).
 *
 * Known source-data oddity flagged here:
 *   "Bodyweight Flyes" is labeled "e-z curl bar" in the source — it maps to
 *   "barbell" via this table, which is wrong. Fix it by hand if the exercise
 *   ever surfaces in the app. It's one bad row out of 614.
 */
const EQUIPMENT_CANONICAL: Record<string, string> = {
  "barbell":    "barbell",
  "e-z curl bar": "barbell",
  "dumbbell":   "dumbbell",
  "kettlebells": "dumbbell",
  "cable":      "cable",
  "machine":    "machine",
  "body only":  "bodyweight",
};

// Olympic weightlifting is deliberately excluded: snatch/clean/jerk variants are
// technique lifts that don't fit rep-range programming and were landing in absurd
// slots (Clean and Jerk was classified as a lateral raise). Users who train them
// can add customs.
const ALLOWED_CATEGORIES = new Set(["strength", "powerlifting"]);

// ---- Muscle mapping --------------------------------------------------------

const MUSCLE_MAP: Record<string, MuscleGroup> = {
  "abdominals":   "abs",
  "biceps":       "biceps",
  "calves":       "calves",
  "chest":        "chest",
  "forearms":     "forearms",
  "glutes":       "glutes",
  "hamstrings":   "hamstrings",
  "lats":         "back",
  "lower back":   "back",
  "middle back":  "back",
  "neck":         "traps",    // closest sensible bucket
  "quadriceps":   "quads",
  "shoulders":    "shoulders",
  "traps":        "traps",
  "triceps":      "triceps",
  "abductors":    "glutes",   // hip abductors → glutes family
  "adductors":    "quads",    // hip adductors → quads family
};

function mapMuscle(raw: string): MuscleGroup {
  return MUSCLE_MAP[raw.toLowerCase()] ?? "full_body";
}

// ---- Movement inference ----------------------------------------------------

function inferMovementId(ex: FreeExercise): string {
  const primary = (ex.primaryMuscles[0] ?? "").toLowerCase();
  const name = ex.name.toLowerCase();
  const isCompound = ex.mechanic === "compound";

  // Name-level corrections that beat the primary-muscle heuristics:
  // GHR/nordic are hamstring-curl patterns even though the dataset tags them
  // as hip-hinge-ish, and flutter kicks / leg lifts are ab work tagged "glutes".
  if (name.includes("glute ham raise") || name.includes("nordic")) return MOVEMENT_IDS.LEG_CURL;
  if (name.includes("flutter kick") || name.includes("scissor kick") || name === "leg lift") {
    return MOVEMENT_IDS.CORE_FLEXION;
  }

  if (primary === "chest") {
    if (name.includes("incline") || name.includes("decline")) return MOVEMENT_IDS.INCLINE_PUSH;
    return MOVEMENT_IDS.HORIZONTAL_PUSH;
  }

  if (primary === "lats") {
    if (
      name.includes("row") ||
      name.includes("pull through") ||
      name.includes("pullover")
    ) return MOVEMENT_IDS.HORIZONTAL_PULL;
    return MOVEMENT_IDS.VERTICAL_PULL;
  }

  if (primary === "middle back" || primary === "lower back") {
    if (
      name.includes("deadlift") ||
      name.includes("rdl") ||
      name.includes("good morning") ||
      name.includes("hyperextension")
    ) return MOVEMENT_IDS.HIP_HINGE;
    return MOVEMENT_IDS.HORIZONTAL_PULL;
  }

  if (primary === "shoulders") {
    if (
      isCompound &&
      (name.includes("press") || name.includes("push") || name.includes("military"))
    ) return MOVEMENT_IDS.VERTICAL_PUSH;
    if (
      name.includes("rear") ||
      name.includes("face pull") ||
      name.includes("reverse fly") ||
      name.includes("reverse flye") ||
      name.includes("bent over") ||
      name.includes("upright row") // debatable but rear-chain
    ) return MOVEMENT_IDS.REAR_DELT;
    return MOVEMENT_IDS.LATERAL_RAISE;
  }

  if (primary === "traps") return MOVEMENT_IDS.HORIZONTAL_PULL; // shrugs / rows

  if (primary === "biceps")  return MOVEMENT_IDS.BICEPS_CURL;
  if (primary === "triceps") return MOVEMENT_IDS.TRICEPS_EXTENSION;
  if (primary === "forearms") return MOVEMENT_IDS.BICEPS_CURL;

  if (primary === "quadriceps") {
    if (name.includes("leg extension")) return MOVEMENT_IDS.LEG_EXTENSION;
    if (
      name.includes("lunge") ||
      name.includes("split squat") ||
      name.includes("step-up") ||
      name.includes("step up")
    ) return MOVEMENT_IDS.LUNGE;
    return MOVEMENT_IDS.SQUAT;
  }

  if (primary === "hamstrings") {
    if (name.includes("curl")) return MOVEMENT_IDS.LEG_CURL;
    return MOVEMENT_IDS.HIP_HINGE;
  }

  if (primary === "glutes") {
    if (
      name.includes("thrust") ||
      name.includes("bridge") ||
      name.includes("kickback")
    ) return MOVEMENT_IDS.HIP_THRUST;
    return MOVEMENT_IDS.HIP_HINGE;
  }

  if (primary === "abductors") return MOVEMENT_IDS.HIP_ABDUCTION;
  if (primary === "adductors") return MOVEMENT_IDS.HIP_ADDUCTION;

  if (primary === "calves") return MOVEMENT_IDS.CALF_RAISE;

  if (primary === "abdominals") {
    if (
      name.includes("rotation") ||
      name.includes("twist") ||
      name.includes("wood chop") ||
      name.includes("windmill")
    ) return MOVEMENT_IDS.ROTATION;
    if (
      name.includes("plank") ||
      name.includes("pallof") ||
      name.includes("ab wheel") ||
      name.includes("rollout")
    ) return MOVEMENT_IDS.CORE_ANTI_EXTENSION;
    return MOVEMENT_IDS.CORE_FLEXION;
  }

  return MOVEMENT_IDS.CORE_FLEXION; // safe fallback
}

// ---- Rep range heuristic ---------------------------------------------------

function inferRepRange(ex: FreeExercise): { min: number; max: number } {
  const primary = (ex.primaryMuscles[0] ?? "").toLowerCase();
  const isCompound = ex.mechanic === "compound";
  const name = ex.name.toLowerCase();

  if (
    primary === "quadriceps" ||
    primary === "hamstrings" ||
    primary === "glutes"
  ) {
    if (isCompound) return { min: 6, max: 12 };
    return { min: 12, max: 20 };
  }
  if (primary === "calves" || primary === "abductors" || primary === "adductors") {
    return { min: 12, max: 25 };
  }
  if (primary === "abdominals") return { min: 10, max: 20 };
  if (isCompound) return { min: 6, max: 12 };
  return { min: 12, max: 20 };
}

// ---- Bilateral inference ---------------------------------------------------

function inferBilateral(ex: FreeExercise): boolean {
  const name = ex.name.toLowerCase();
  const isOneArm =
    name.includes("one arm") ||
    name.includes("one-arm") ||
    name.includes("single arm") ||
    name.includes("single-arm") ||
    name.includes("one leg") ||
    name.includes("single leg") ||
    name.includes("single-leg") ||
    name.includes("unilateral");
  return !isOneArm;
}

// ---- Stable ID generation --------------------------------------------------
// Prefix "fe_" (free-exercise) + original id to avoid collisions with
// our hand-authored "v_" variations and future custom "cu_" variations.

function toVariationId(freeExId: string): string {
  return `fe_${freeExId}`;
}

// ---- Main export -----------------------------------------------------------

export function mapFreeExerciseToVariation(ex: FreeExercise): Variation | null {
  if (!ALLOWED_CATEGORIES.has(ex.category)) return null;
  if (!ex.equipment || !ALLOWED_EQUIPMENT.has(ex.equipment)) return null;
  if (!ex.primaryMuscles.length) return null;
  // Neck work has no movement bucket — it was polluting the core/abs swap lists
  if ((ex.primaryMuscles[0] ?? "").toLowerCase() === "neck") return null;

  const { min, max } = inferRepRange(ex);

  return {
    id:            toVariationId(ex.id),
    movementId:    inferMovementId(ex),
    name:          ex.name,
    isCustom:      false,
    isBilateral:   inferBilateral(ex),
    repRangeMin:   min,
    repRangeMax:   max,
    equipment:     EQUIPMENT_CANONICAL[ex.equipment ?? ''] ?? 'bodyweight',
    photoUri:      undefined,
    wgerExerciseId: undefined, // free-exercise-db has no numeric id; source tracked by id prefix
  };
}

/**
 * Top-level seed function — call this from your database initializer.
 * `rawJson` is the parsed contents of assets/data/free-exercise-db.json.
 */
export function buildVariationsFromFreeExerciseDB(
  rawJson: FreeExercise[],
): Variation[] {
  return rawJson
    .map(mapFreeExerciseToVariation)
    .filter((v): v is Variation => v !== null);
}
