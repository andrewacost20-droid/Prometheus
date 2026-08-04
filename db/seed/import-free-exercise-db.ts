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

/**
 * Excluded by name, regardless of how the source dataset categorises them.
 *
 * ALLOWED_CATEGORIES already drops the "olympic weightlifting" category, but the
 * kettlebell and dumbbell versions of the same lifts are filed as "strength" and
 * sailed straight through. A full library review found 25 of them scattered
 * across three movements — a lifter asking for a lateral raise could be given a
 * One-Arm Kettlebell Snatch, and one asking for a deadlift could be given a
 * Power Clean.
 *
 * These are technique lifts. They are coached over months, they are not
 * programmed to a rep range with an RIR target, and this app cannot see form.
 * Users who train them can add them as custom exercises.
 */
function isExcludedByName(name: string): boolean {
  const n = name.toLowerCase();

  // "Front Squat (Clean Grip)" is a squat and must survive the clean filter.
  if (/clean grip/.test(n)) return false;

  return (
    /\b(clean|snatch|jerk|thruster)\b/.test(n)     // olympic derivatives
    || /turkish get[- ]?up|windmill/.test(n)        // loaded carries-with-rotation
    || /high pull/.test(n)                          // olympic pull derivative
    || /linear jammer|pirate ships|power partials/.test(n)  // novelty/obscure
    || /wind sprints/.test(n)                       // conditioning, not a lift
    || /internal rotation|external rotation/.test(n) // rotator-cuff prehab, not
                                                     // delt work — these sat in
                                                     // the lateral-raise pool
  );
}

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

  // Corrections for movements the primary-muscle heuristic files under the
  // wrong pattern entirely. Each was found by tools/sim/library_audit.ts, which
  // compares the assigned movement against what the exercise is called.
  if (name.includes("shrug")) return MOVEMENT_IDS.SHRUG;

  // Wrist/finger work is forearm training, not biceps. The muscle map sends
  // "forearms" to the biceps curl, which let a wrist curl fill a biceps slot.
  if (/wrist|finger curl|pronation|supination/.test(name)) return MOVEMENT_IDS.FOREARM;

  // Bench-press variants the dataset lists as triceps-primary. Filed as triceps
  // ISOLATION they inherited isolation rep ranges and rest — a barbell bench
  // press prescribed at 15 reps with 75 seconds between sets.
  if (
    /bench press|floor press|board press|pin press|jm press|tate press/.test(name)
    && !/triceps extension|skullcrusher|skull crusher/.test(name)
  ) {
    if (/decline/.test(name)) return MOVEMENT_IDS.HORIZONTAL_PUSH;
    if (/incline/.test(name)) return MOVEMENT_IDS.INCLINE_PUSH;
    return MOVEMENT_IDS.HORIZONTAL_PUSH;
  }

  // A decline press is not an incline press. Grouping them meant a template
  // asking for incline work (upper chest) could hand back a decline press.
  if (/decline/.test(name) && /press|push/.test(name) && !/extension|fly/.test(name)) {
    return MOVEMENT_IDS.HORIZONTAL_PUSH;
  }

  // Upright rows and reverse flyes are rear-delt work. The existing checks
  // looked for the exact strings "upright row" and "reverse fly", so
  // "Upright Barbell Row" and "Reverse Machine Flyes" both slipped past.
  if (/upright.*row/.test(name)) return MOVEMENT_IDS.REAR_DELT;
  if (/reverse.*(fly|flye)/.test(name)) return MOVEMENT_IDS.REAR_DELT;
  if (/cuban press/.test(name)) return MOVEMENT_IDS.REAR_DELT;

  // A rack pull is a partial deadlift, not a row.
  if (/rack pull/.test(name)) return MOVEMENT_IDS.HIP_HINGE;

  // Lunges and step-ups filed by glute/hamstring primary landed on the hinge.
  if (/lunge|step[- ]?up|split squat/.test(name)) return MOVEMENT_IDS.LUNGE;

  // Anti-rotation and rotational work sitting in the crunch bucket.
  if (/judo flip|landmine 180|cable lift|figure 8|pass between|spell caster/.test(name)) {
    return MOVEMENT_IDS.ROTATION;
  }

  // Circular dumbbell/cable chest work — single-joint, not a press.
  if (/around the world|iron cross/.test(name)) return MOVEMENT_IDS.CHEST_FLY;
  // A pullover is single-joint accessory work for the chest and lats. Filed by
  // muscle it became a compound press or row, i.e. a candidate to BE the day's
  // bench or barbell row.
  if (name.includes("pullover")) return MOVEMENT_IDS.CHEST_FLY;
  // "Cable Incline Pushdown" is a triceps movement that landed on vertical pull.
  if (name.includes("pushdown")) return MOVEMENT_IDS.TRICEPS_EXTENSION;
  // "Cable Deadlifts" is a hinge; it was filed as a squat because the dataset
  // lists quadriceps first.
  if (name.includes("deadlift") && !name.includes("stiff") && !name.includes("romanian")) {
    return MOVEMENT_IDS.HIP_HINGE;
  }
  if (name.includes("adduction") || name.includes("adductor")) return MOVEMENT_IDS.HIP_ADDUCTION;
  if (name.includes("abduction") || name.includes("abductor")) return MOVEMENT_IDS.HIP_ABDUCTION;

  if (primary === "chest") {
    // Flyes, crossovers and pec deck are single-joint accessory work, not
    // presses. Mapping by muscle alone filed all 17 of them as compound
    // pressing, which meant the only slot they could occupy was the day's main
    // press — so they were either a bad substitute for the bench or (once
    // scored out of compound slots) unreachable entirely. The incline/decline
    // check must come second: "Incline Dumbbell Flyes" is a fly, not a press.
    if (
      name.includes("fly") ||        // covers "flye", "flyes"
      name.includes("crossover") ||
      name.includes("cross-over") ||
      name.includes("pec deck") ||
      name.includes("butterfly")
    ) return MOVEMENT_IDS.CHEST_FLY;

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
    // "One-Legged Cable Kickback" and "Kettlebell One-Legged Deadlift" matched
    // none of the above: the hyphen defeats "one leg" and the -ged suffix
    // defeats "one-leg". They were logged as bilateral, so a per-side rep
    // target was recorded as a total.
    name.includes("one-leg") ||
    name.includes("one-arm") ||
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
  if (isExcludedByName(ex.name)) return null;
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
