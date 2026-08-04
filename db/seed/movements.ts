/**
 * Seed data for Tier 1 — Movements.
 *
 * These are the ~20 fundamental movement patterns the app reasons about.
 * They are static and ship with the app; users never see or edit them directly.
 *
 * wger category IDs (for cross-reference when importing variations):
 *   8=Arms, 9=Legs, 10=Abs, 11=Chest, 12=Back, 13=Shoulders, 14=Calves, 15=Cardio
 *
 * Rep range heuristic seeded onto child Variations:
 *   Compound movements → 5–8 (strength) or 6–12 (hypertrophy)
 *   Isolation movements → 12–20
 */

import type { Movement } from "../types";
import { randomUUID } from "expo-crypto";

// IDs are stable strings defined here so FK references in the variation seed work.
export const MOVEMENT_IDS = {
  HORIZONTAL_PUSH:       "mv_horiz_push",
  INCLINE_PUSH:          "mv_incline_push",
  HORIZONTAL_PULL:       "mv_horiz_pull",
  VERTICAL_PUSH:         "mv_vert_push",
  VERTICAL_PULL:         "mv_vert_pull",
  SQUAT:                 "mv_squat",
  HIP_HINGE:             "mv_hip_hinge",
  HIP_THRUST:            "mv_hip_thrust",
  LUNGE:                 "mv_lunge",
  LEG_CURL:              "mv_leg_curl",
  LEG_EXTENSION:         "mv_leg_ext",
  HIP_ABDUCTION:         "mv_hip_abd",
  HIP_ADDUCTION:         "mv_hip_add",
  CALF_RAISE:            "mv_calf_raise",
  BICEPS_CURL:           "mv_biceps_curl",
  TRICEPS_EXTENSION:     "mv_triceps_ext",
  CHEST_FLY:             "mv_chest_fly",
  SHRUG:                 "mv_shrug",
  FOREARM:               "mv_forearm",
  LATERAL_RAISE:         "mv_lateral_raise",
  REAR_DELT:             "mv_rear_delt",
  CORE_ANTI_EXTENSION:   "mv_core_anti_ext",
  CORE_FLEXION:          "mv_core_flex",
  ROTATION:              "mv_rotation",
  CARRY:                 "mv_carry",
} as const;

export const SEED_MOVEMENTS: Movement[] = [
  {
    id: MOVEMENT_IDS.HORIZONTAL_PUSH,
    name: "Horizontal Push",
    pattern: "horizontal_push",
    primaryMuscle: "chest",
    secondaryMuscles: ["shoulders", "triceps"],
    isCompound: true,
    defaultBilateral: true,
    wgerCategoryId: 11,
  },
  {
    id: MOVEMENT_IDS.INCLINE_PUSH,
    name: "Incline Push",
    pattern: "horizontal_push",
    primaryMuscle: "chest",
    secondaryMuscles: ["shoulders", "triceps"],
    isCompound: true,
    defaultBilateral: true,
    wgerCategoryId: 11,
  },
  {
    id: MOVEMENT_IDS.HORIZONTAL_PULL,
    name: "Horizontal Pull",
    pattern: "horizontal_pull",
    primaryMuscle: "back",
    secondaryMuscles: ["biceps", "forearms"],
    isCompound: true,
    defaultBilateral: true,
    wgerCategoryId: 12,
  },
  {
    id: MOVEMENT_IDS.VERTICAL_PUSH,
    name: "Vertical Push",
    pattern: "vertical_push",
    primaryMuscle: "shoulders",
    secondaryMuscles: ["triceps"],
    isCompound: true,
    defaultBilateral: true,
    wgerCategoryId: 13,
  },
  {
    id: MOVEMENT_IDS.VERTICAL_PULL,
    name: "Vertical Pull",
    pattern: "vertical_pull",
    primaryMuscle: "back",
    secondaryMuscles: ["biceps", "forearms"],
    isCompound: true,
    defaultBilateral: true,
    wgerCategoryId: 12,
  },
  {
    id: MOVEMENT_IDS.SQUAT,
    name: "Squat",
    pattern: "squat",
    primaryMuscle: "quads",
    secondaryMuscles: ["glutes", "hamstrings"],
    isCompound: true,
    defaultBilateral: true,
    wgerCategoryId: 9,
  },
  {
    id: MOVEMENT_IDS.HIP_HINGE,
    name: "Hip Hinge",
    pattern: "hip_hinge",
    primaryMuscle: "hamstrings",
    secondaryMuscles: ["glutes", "back"],
    isCompound: true,
    defaultBilateral: true,
    wgerCategoryId: 9,
  },
  {
    id: MOVEMENT_IDS.HIP_THRUST,
    name: "Hip Thrust",
    pattern: "hip_hinge",
    primaryMuscle: "glutes",
    secondaryMuscles: ["hamstrings", "quads"],
    isCompound: true,
    defaultBilateral: true,
    wgerCategoryId: 9,
  },
  {
    id: MOVEMENT_IDS.LUNGE,
    name: "Lunge / Split Squat",
    pattern: "lunge",
    primaryMuscle: "quads",
    secondaryMuscles: ["glutes", "hamstrings"],
    isCompound: true,
    defaultBilateral: false,   // unilateral by nature
    wgerCategoryId: 9,
  },
  {
    id: MOVEMENT_IDS.LEG_CURL,
    name: "Leg Curl",
    pattern: "isolation",
    primaryMuscle: "hamstrings",
    secondaryMuscles: ["calves"],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 9,
  },
  {
    id: MOVEMENT_IDS.LEG_EXTENSION,
    name: "Leg Extension",
    pattern: "isolation",
    primaryMuscle: "quads",
    secondaryMuscles: [],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 9,
  },
  {
    id: MOVEMENT_IDS.HIP_ABDUCTION,
    name: "Hip Abduction",
    pattern: "isolation",
    primaryMuscle: "glutes",
    secondaryMuscles: [],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 9,
  },
  {
    id: MOVEMENT_IDS.HIP_ADDUCTION,
    name: "Hip Adduction",
    pattern: "isolation",
    primaryMuscle: "quads",    // adductors — closest bucket
    secondaryMuscles: [],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 9,
  },
  {
    id: MOVEMENT_IDS.CALF_RAISE,
    name: "Calf Raise",
    pattern: "isolation",
    primaryMuscle: "calves",
    secondaryMuscles: [],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 14,
  },
  {
    id: MOVEMENT_IDS.BICEPS_CURL,
    name: "Biceps Curl",
    pattern: "isolation",
    primaryMuscle: "biceps",
    secondaryMuscles: ["forearms"],
    isCompound: false,
    defaultBilateral: false,   // dumbbells are typically unilateral
    wgerCategoryId: 8,
  },
  {
    id: MOVEMENT_IDS.TRICEPS_EXTENSION,
    name: "Triceps Extension",
    pattern: "isolation",
    primaryMuscle: "triceps",
    secondaryMuscles: [],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 8,
  },
  {
    // Chest was the only upper-body muscle in the app with no isolation
    // movement: shoulders had lateral raises, rear delts had reverse flyes,
    // arms had curls and extensions, and chest had pressing only. That capped
    // it at one exercise per upper day and ~6 weekly sets, below the 10-set
    // benchmark this app commits to elsewhere. Flyes, crossovers and pec deck
    // all existed in the library but were filed under "Horizontal Push", so
    // nothing could ever select them as accessory work.
    id: MOVEMENT_IDS.CHEST_FLY,
    name: "Chest Fly",
    pattern: "isolation",
    primaryMuscle: "chest",
    secondaryMuscles: ["shoulders"],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 11,
  },
  {
    // Traps had no movement of their own, so every shrug was filed as a
    // "Horizontal Pull" — the same bucket as barbell rows. A shrug is trap
    // isolation and nothing like a row: it could be offered as a swap for the
    // day's rowing, and the library listed it under rows. No template requires
    // this movement; it exists so shrugs are described honestly and can be
    // chosen deliberately.
    id: MOVEMENT_IDS.SHRUG,
    name: "Shrug",
    pattern: "isolation",
    primaryMuscle: "traps",
    secondaryMuscles: ["back"],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 12,
  },
  {
    // The importer mapped forearms -> biceps curl, so 17 wrist and finger curls
    // were counted as biceps work and could fill a biceps accessory slot. A
    // wrist curl does essentially nothing for the biceps.
    id: MOVEMENT_IDS.FOREARM,
    name: "Wrist / Forearm",
    pattern: "isolation",
    primaryMuscle: "forearms",
    secondaryMuscles: [],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 12,
  },
  {
    id: MOVEMENT_IDS.LATERAL_RAISE,
    name: "Lateral Raise",
    pattern: "isolation",
    primaryMuscle: "shoulders",
    secondaryMuscles: [],
    isCompound: false,
    defaultBilateral: false,
    wgerCategoryId: 13,
  },
  {
    id: MOVEMENT_IDS.REAR_DELT,
    name: "Rear Delt",
    pattern: "isolation",
    primaryMuscle: "shoulders",
    secondaryMuscles: ["back"],
    isCompound: false,
    defaultBilateral: false,
    wgerCategoryId: 13,
  },
  {
    id: MOVEMENT_IDS.CORE_ANTI_EXTENSION,
    name: "Core Anti-Extension",
    pattern: "core",
    primaryMuscle: "abs",
    secondaryMuscles: [],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 10,
  },
  {
    id: MOVEMENT_IDS.CORE_FLEXION,
    name: "Core Flexion",
    pattern: "core",
    primaryMuscle: "abs",
    secondaryMuscles: [],
    isCompound: false,
    defaultBilateral: true,
    wgerCategoryId: 10,
  },
  {
    id: MOVEMENT_IDS.ROTATION,
    name: "Rotation / Anti-Rotation",
    pattern: "rotation",
    primaryMuscle: "abs",
    secondaryMuscles: ["back"],
    isCompound: false,
    defaultBilateral: false,
    wgerCategoryId: 10,
  },
  {
    id: MOVEMENT_IDS.CARRY,
    name: "Carry",
    pattern: "carry",
    primaryMuscle: "full_body",
    secondaryMuscles: ["forearms", "abs"],
    isCompound: true,
    defaultBilateral: false,
    wgerCategoryId: undefined,
  },
];
