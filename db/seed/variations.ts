/**
 * Hand-authored variation supplements.
 *
 * These fill gaps that free-exercise-db doesn't cover:
 *   - Named machines the spec calls out that aren't in the dataset
 *   - Common gym machines where the dataset only has the barbell equivalent
 *
 * IDs use the "v_" prefix. free-exercise-db entries use "fe_". Custom user
 * entries will use "cu_" + uuid. None of these namespaces overlap.
 *
 * All behave identically to imported variations — same table, same queries,
 * same history tracking. isCustom=false here because these ship with the app.
 */

import type { Variation } from "../types";
import { MOVEMENT_IDS } from "./movements";

type VariationSeed = Omit<Variation, "id"> & { id: string };

export const SUPPLEMENT_VARIATIONS: VariationSeed[] = [
  // Hack Squat Machine — free-exercise-db only has "Barbell Hack Squat"
  { id: "v_hack_squat_machine",  movementId: MOVEMENT_IDS.SQUAT,       name: "Hack Squat Machine",          isCustom: false, isBilateral: true,  repRangeMin: 8,  repRangeMax: 15, equipment: "machine" },

  // Hip Thrust Machine — not in free-exercise-db at all
  { id: "v_hip_thrust_machine",  movementId: MOVEMENT_IDS.HIP_THRUST,  name: "Hip Thrust Machine",          isCustom: false, isBilateral: true,  repRangeMin: 10, repRangeMax: 20, equipment: "machine" },

  // Lat Pulldown Machine (plate-loaded / branded) — dataset only has cable pulldowns
  { id: "v_lat_pulldown_machine", movementId: MOVEMENT_IDS.VERTICAL_PULL, name: "Lat Pulldown Machine",    isCustom: false, isBilateral: true,  repRangeMin: 8,  repRangeMax: 15, equipment: "machine" },

  // Hip Abduction Machine — dataset has "Thigh Abductor" which is the same thing;
  // keeping this alias because it's the name users will search for
  { id: "v_hip_abduction_machine", movementId: MOVEMENT_IDS.HIP_ABDUCTION, name: "Hip Abduction Machine", isCustom: false, isBilateral: true,  repRangeMin: 15, repRangeMax: 25, equipment: "machine" },

  // Hip Adduction Machine — same reasoning as above
  { id: "v_hip_adduction_machine", movementId: MOVEMENT_IDS.HIP_ADDUCTION, name: "Hip Adduction Machine", isCustom: false, isBilateral: true,  repRangeMin: 15, repRangeMax: 25, equipment: "machine" },

  // Seated Row Machine (plate-loaded, not cable) — dataset has cable seated rows only
  { id: "v_seated_row_machine",  movementId: MOVEMENT_IDS.HORIZONTAL_PULL, name: "Seated Row Machine",    isCustom: false, isBilateral: true,  repRangeMin: 8,  repRangeMax: 15, equipment: "machine" },

  // Assisted Pull-Up Machine
  { id: "v_assisted_pullup",     movementId: MOVEMENT_IDS.VERTICAL_PULL, name: "Assisted Pull-Up Machine", isCustom: false, isBilateral: true,  repRangeMin: 8,  repRangeMax: 15, equipment: "machine" },

  // Pec Deck / Chest Fly Machine — dataset has "Butterfly" which is the same machine;
  // keeping the common name
  { id: "v_pec_deck",            movementId: MOVEMENT_IDS.CHEST_FLY, name: "Pec Deck / Chest Fly Machine", isCustom: false, isBilateral: true, repRangeMin: 12, repRangeMax: 20, equipment: "machine" },

  // Cable Glute Kickback — unilateral, maps to hip thrust movement
  { id: "v_cable_kickback",      movementId: MOVEMENT_IDS.HIP_THRUST,  name: "Cable Glute Kickback",        isCustom: false, isBilateral: false, repRangeMin: 12, repRangeMax: 20, equipment: "cable" },

  // Smith Machine Hip Thrust — not in the dataset. (Smith Machine SQUAT was
  // removed from supplements: free-exercise-db already ships one and the
  // duplicate showed up twice in swap lists.)
  { id: "v_smith_hip_thrust",    movementId: MOVEMENT_IDS.HIP_THRUST,  name: "Smith Machine Hip Thrust",    isCustom: false, isBilateral: true,  repRangeMin: 10, repRangeMax: 20, equipment: "machine" },

  // Standing Cable Lateral Raise — dataset only has seated cable lateral raise
  { id: "v_cable_lateral_raise_standing", movementId: MOVEMENT_IDS.LATERAL_RAISE, name: "Cable Lateral Raise", isCustom: false, isBilateral: false, repRangeMin: 15, repRangeMax: 25, equipment: "cable" },

  // ── Bodyweight / home-gym gap fills ─────────────────────────────────────
  // free-exercise-db has zero bodyweight options for these template movements,
  // which left slots empty for bodyweight and limited home-gym users.
  // Pike Push-Up — the standard bodyweight overhead-press progression, and
  // absent from free-exercise-db entirely. Without it the ONLY bodyweight
  // vertical push in the library was the handstand push-up, so once that was
  // correctly marked beginner-unsafe a novice training at home with no
  // equipment received no shoulder work at all.
  { id: "v_pike_pushup",         movementId: MOVEMENT_IDS.VERTICAL_PUSH, name: "Pike Push-Up",              isCustom: false, isBilateral: true,  repRangeMin: 6,  repRangeMax: 15, equipment: "bodyweight" },
  // Elevated variant so the pattern still progresses once flat pikes are easy.
  { id: "v_elevated_pike_pushup", movementId: MOVEMENT_IDS.VERTICAL_PUSH, name: "Feet-Elevated Pike Push-Up", isCustom: false, isBilateral: true, repRangeMin: 5, repRangeMax: 12, equipment: "bodyweight" },

  { id: "v_bw_walking_lunge",    movementId: MOVEMENT_IDS.LUNGE,       name: "Bodyweight Walking Lunge",    isCustom: false, isBilateral: false, repRangeMin: 10, repRangeMax: 20, equipment: "bodyweight" },
  { id: "v_bw_split_squat",      movementId: MOVEMENT_IDS.LUNGE,       name: "Bodyweight Split Squat",      isCustom: false, isBilateral: false, repRangeMin: 10, repRangeMax: 20, equipment: "bodyweight" },
  { id: "v_single_leg_calf_raise", movementId: MOVEMENT_IDS.CALF_RAISE, name: "Single-Leg Calf Raise",      isCustom: false, isBilateral: false, repRangeMin: 12, repRangeMax: 25, equipment: "bodyweight" },
  { id: "v_nordic_curl",         movementId: MOVEMENT_IDS.LEG_CURL,    name: "Nordic Hamstring Curl",       isCustom: false, isBilateral: true,  repRangeMin: 5,  repRangeMax: 12, equipment: "bodyweight" },
  { id: "v_sissy_squat",         movementId: MOVEMENT_IDS.LEG_EXTENSION, name: "Sissy Squat",               isCustom: false, isBilateral: true,  repRangeMin: 10, repRangeMax: 20, equipment: "bodyweight" },
  { id: "v_inverted_row",        movementId: MOVEMENT_IDS.HORIZONTAL_PULL, name: "Inverted Row",            isCustom: false, isBilateral: true,  repRangeMin: 8,  repRangeMax: 15, equipment: "bodyweight" },
  { id: "v_db_leg_curl",         movementId: MOVEMENT_IDS.LEG_CURL,    name: "Dumbbell Leg Curl",           isCustom: false, isBilateral: true,  repRangeMin: 10, repRangeMax: 20, equipment: "dumbbell" },

  // Band accessories — for bodyweight users who check "Resistance Bands"
  { id: "v_band_row",            movementId: MOVEMENT_IDS.HORIZONTAL_PULL, name: "Resistance Band Row",        isCustom: false, isBilateral: true,  repRangeMin: 12, repRangeMax: 20, equipment: "bodyweight" },
  { id: "v_band_lateral_raise",  movementId: MOVEMENT_IDS.LATERAL_RAISE, name: "Resistance Band Lateral Raise", isCustom: false, isBilateral: true, repRangeMin: 15, repRangeMax: 25, equipment: "bodyweight" },
  { id: "v_band_face_pull",      movementId: MOVEMENT_IDS.REAR_DELT,   name: "Resistance Band Face Pull",   isCustom: false, isBilateral: true,  repRangeMin: 15, repRangeMax: 25, equipment: "bodyweight" },
  { id: "v_band_curl",           movementId: MOVEMENT_IDS.BICEPS_CURL, name: "Resistance Band Curl",        isCustom: false, isBilateral: true,  repRangeMin: 12, repRangeMax: 20, equipment: "bodyweight" },
];
