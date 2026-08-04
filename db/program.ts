/**
 * Program generator — turns onboarding answers into a structured workout program.
 *
 * Template system:
 *   1. `resolveSplit` maps coach_decides → concrete split based on daysPerWeek
 *   2. TEMPLATE_POOL defines ordered session templates per split (Upper A, Lower A, …)
 *   3. Each template slot names a movementId + base set count + compound flag
 *   4. `pickVariation` queries the DB for exercises matching that movement + equipment
 *   5. GOAL_PARAMS drives rep ranges, rest periods, and set count multipliers
 *   6. EXPERIENCE_MULT scales total volume up/down by training age
 *
 * getNextSession:
 *   Finds the last completed session in the program's sequence, returns the next
 *   one (modulo total days). First-time → day 0.
 */

import { randomUUID } from 'expo-crypto';
import { db } from './client';
import {
  programs, programDays, programExercises,
  variations, movements, sessions, exercisesInSession, sets,
} from './schema';
import { eq, and, isNotNull, desc } from 'drizzle-orm';
import type { UserProfile } from './profile';
import { getProgression, baselineFor } from './progression';
import { getProfile } from './profile';
import { itemsForProfile, fitsOwnedItems } from './equipmentCatalog';
import { isDeloadWeek, DELOAD_SETS_MULT, DELOAD_WEIGHT_MULT } from './deload';
import { targetRir } from './rir';
import { prescribeCardio, cardioOptions, cardioMinutesInBudget, cardioNeedsOwnDay, liftingMinutes, CardioPrescription, CardioOption, CardioContext } from './cardio';
import { recentCardioModalities, favoredCardioModalities } from './cardioLog';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PlanExercise {
  variationId:   string;
  name:          string;
  muscleGroup:   string;
  muscleColor:   string;
  plannedSets:   number;
  plannedWeight: number;        // progression-suggested working weight
  plannedReps:   number;        // progression-suggested rep target per set
  repRangeMin:   number;
  repRangeMax:   number;
  restSeconds:   number;
  movementId:    string;
  isCompound:    boolean;
  orderIndex:    number;
  equipment:     string | null; // barbell | dumbbell | cable | machine | bodyweight
  isBilateral:   boolean;       // false = unilateral (reps count per side)
  rirTarget:     string;        // coach's proximity-to-failure prescription
  lastSummary:   string | null; // e.g. "135 lbs × 8, 8, 7 · Hard"
  coachNote:     string | null; // progression reasoning shown to the user
}

export interface WorkoutPlan {
  programDayId: string;
  sessionName:  string;
  exercises:    PlanExercise[];
  cardio:       CardioPrescription | null;  // null = off, or nothing they own fits
  cardioAlts:   CardioOption[];             // ranked alternatives for the swap sheet
}

/** Muscle labels that mean this session already taxed the legs. */
const LEG_LABELS = new Set(['QUADS', 'HAMSTRINGS', 'GLUTES', 'CALVES']);

/**
 * Build the cardio context. Shared by the finisher path and the rest-day path
 * so both use identical rules and dosing.
 */
async function cardioCtxFor(trainsLegs: boolean): Promise<CardioContext | null> {
  const profile = await getProfile();
  if (!profile?.cardioEnabled) return null;

  const split = (s: string | null | undefined) =>
    new Set((s ?? '').split(',').map(x => x.trim()).filter(Boolean));

  return {
    goal:            profile.goal ?? 'general',
    owned:           itemsForProfile(profile.equipment ?? '', profile.equipmentItems),
    trainsLegs,
    liked:           split(profile.cardioLiked),
    disliked:        split(profile.cardioDisliked),
    isDeload:        isDeloadWeek(profile),
    minutesOverride: cardioMinutesInBudget(profile, false),
    recent:          await recentCardioModalities(),
    favored:         await favoredCardioModalities(),
    daysPerWeek:     profile.daysPerWeek ?? null,
  };
}

/**
 * Cardio for a NON-lifting day — what "separate days" actually means.
 *
 * Before this existed, choosing "separate days" at intake produced no cardio
 * anywhere: the finisher path skipped it and nothing else generated it. The
 * intake was offering something the app didn't do.
 *
 * Rest days are also the lowest-interference arrangement there is — no lifting
 * happened, so nothing is competing. Legs are treated as un-trained, which
 * unlocks the modalities a leg day would rule out.
 */
export async function getRestDayCardio(): Promise<CardioPrescription | null> {
  const profile = await getProfile();
  if (!profile?.cardioEnabled) return null;

  // Placements that put cardio on its own days, PLUS anyone whose session is
  // too short to hold a real block — their cardio has to live somewhere.
  const ownDayByChoice = profile.cardioPlacement === 'separate' || profile.cardioPlacement === 'both';
  if (!ownDayByChoice && !cardioNeedsOwnDay(profile)) return null;

  const ctx = await cardioCtxFor(false);
  return ctx ? prescribeCardio(ctx) : null;
}

/**
 * Cardio always goes AFTER the lift (see db/cardio.ts for why), so this runs
 * off the finished exercise list and can see whether legs were trained.
 */
async function buildCardio(
  exercises: PlanExercise[],
): Promise<{ cardio: CardioPrescription | null; alts: CardioOption[] }> {
  const profile = await getProfile();
  if (!profile?.cardioEnabled) return { cardio: null, alts: [] };
  // 'separate' means cardio lives on its own days, not tacked onto this one.
  if (profile.cardioPlacement === 'separate') return { cardio: null, alts: [] };

  const split = (s: string | null | undefined) =>
    new Set((s ?? '').split(',').map(x => x.trim()).filter(Boolean));

  const ctx: CardioContext = {
    goal:            profile.goal ?? 'general',
    owned:           itemsForProfile(profile.equipment ?? '', profile.equipmentItems),
    trainsLegs:      exercises.some(e => LEG_LABELS.has(e.muscleGroup)),
    liked:           split(profile.cardioLiked),
    disliked:        split(profile.cardioDisliked),
    isDeload:        isDeloadWeek(profile),
    // Already reconciled against the session budget, so the prescription and
    // the exercise count can never disagree about how long cardio takes.
    minutesOverride: cardioMinutesInBudget(profile, false),
    daysPerWeek:     profile.daysPerWeek ?? null,
    recent:          await recentCardioModalities(),
    favored:         await favoredCardioModalities(),
  };

  return { cardio: prescribeCardio(ctx), alts: cardioOptions(ctx) };
}

interface Slot {
  movementId:  string;
  baseSets:    number;
  isCompound:  boolean;
  variantIdx:  number;  // which exercise from filtered list (0=first, 1=second for A/B variety)
}

interface DayTemplate {
  name:  string;
  slots: Slot[];
}

// ---------------------------------------------------------------------------
// Goal parameters (rep ranges, rest, set multipliers)
// ---------------------------------------------------------------------------

interface GoalParams {
  compoundReps:  [number, number];
  isolationReps: [number, number];
  compoundRest:  number;
  isolationRest: number;
  compoundMult:  number;
  isolationMult: number;
}

export const GOAL_PARAMS: Record<string, GoalParams> = {
  hypertrophy: {
    compoundReps:  [6,  10], isolationReps: [10, 20],
    compoundRest:  150,      isolationRest: 75,
    compoundMult:  1.0,      isolationMult: 1.0,
  },
  strength: {
    compoundReps:  [3,   6], isolationReps: [8,  12],
    compoundRest:  210,      isolationRest: 90,
    compoundMult:  0.9,      isolationMult: 0.7,
  },
  fat_loss: {
    compoundReps:  [8,  15], isolationReps: [12, 20],
    compoundRest:  90,       isolationRest: 60,
    compoundMult:  0.9,      isolationMult: 0.9,
  },
  general: {
    compoundReps:  [8,  12], isolationReps: [10, 15],
    compoundRest:  120,      isolationRest: 75,
    compoundMult:  0.9,      isolationMult: 0.9,
  },
};

function experienceMult(exp: string): number {
  if (exp === 'beginner') return 0.75;
  if (exp === 'advanced') return 1.25;
  return 1.0;
}

// ---------------------------------------------------------------------------
// Muscle display metadata (keyed by movementId)
// ---------------------------------------------------------------------------

export const MUSCLE_LABEL: Record<string, string> = {
  mv_horiz_push:    'CHEST',
  mv_incline_push:  'CHEST',
  mv_horiz_pull:    'BACK',
  mv_vert_pull:     'BACK',
  mv_vert_push:     'SHOULDERS',
  mv_chest_fly:     'CHEST',
  mv_shrug:         'TRAPS',
  mv_forearm:       'FOREARMS',
  mv_lateral_raise: 'SHOULDERS',
  mv_rear_delt:     'SHOULDERS',
  mv_squat:         'QUADS',
  mv_lunge:         'QUADS',
  mv_leg_ext:       'QUADS',
  mv_hip_hinge:     'HAMSTRINGS',
  mv_hip_thrust:    'GLUTES',
  mv_leg_curl:      'HAMSTRINGS',
  mv_hip_abd:       'GLUTES',
  mv_calf_raise:    'CALVES',
  mv_biceps_curl:   'BICEPS',
  mv_triceps_ext:   'TRICEPS',
  mv_core_anti_ext: 'CORE',
  mv_core_flex:     'CORE',
};

export const MUSCLE_COLOR: Record<string, string> = {
  mv_horiz_push:    '#ef4444',
  mv_incline_push:  '#ef4444',
  mv_horiz_pull:    '#3b82f6',
  mv_vert_pull:     '#3b82f6',
  mv_vert_push:     '#a855f7',
  mv_chest_fly:     '#ef4444',
  mv_shrug:         '#14b8a6',
  mv_forearm:       '#64748b',
  mv_lateral_raise: '#a855f7',
  mv_rear_delt:     '#a855f7',
  mv_squat:         '#22c55e',
  mv_lunge:         '#22c55e',
  mv_leg_ext:       '#22c55e',
  mv_hip_hinge:     '#f59e0b',
  mv_hip_thrust:    '#f59e0b',
  mv_leg_curl:      '#f59e0b',
  mv_hip_abd:       '#f59e0b',
  mv_calf_raise:    '#6b7280',
  mv_biceps_curl:   '#ec4899',
  mv_triceps_ext:   '#ec4899',
  mv_core_anti_ext: '#6b7280',
  mv_core_flex:     '#6b7280',
};

// ---------------------------------------------------------------------------
// Session templates per split
// ---------------------------------------------------------------------------
// Each pool is ordered. The generator takes the first N (daysPerWeek) templates,
// cycling if N > pool length.

const C = (id: string, baseSets: number, variantIdx: number): Slot =>
  ({ movementId: id, baseSets, isCompound: true,  variantIdx });
const I = (id: string, baseSets: number, variantIdx: number): Slot =>
  ({ movementId: id, baseSets, isCompound: false, variantIdx });

const UPPER_A: DayTemplate = {
  name: 'Upper A',
  slots: [
    C('mv_horiz_push',    3, 0),  // bench press
    C('mv_horiz_pull',    3, 0),  // row
    C('mv_vert_push',     3, 0),  // OHP
    // Chest fly leads the isolation block on every pressing day. Ordering
    // inside the block is by how much INDIRECT work the muscle already gets:
    // triceps pick up ~9-20 secondary sets a week from all the pressing and
    // delts pick up ~6, while chest picks up zero from anything. So when a time
    // budget truncates from the bottom, the muscle with no other source of
    // stimulus is the one that survives.
    I('mv_chest_fly',     3, 0),
    I('mv_lateral_raise', 3, 0),
    I('mv_biceps_curl',   3, 0),
    I('mv_triceps_ext',   3, 0),
  ],
};

const UPPER_B: DayTemplate = {
  name: 'Upper B',
  slots: [
    C('mv_vert_pull',     3, 0),  // lat pulldown / pull-up
    C('mv_incline_push',  3, 0),  // incline press
    C('mv_horiz_pull',    3, 1),  // different row variation
    I('mv_chest_fly',     3, 1),
    I('mv_rear_delt',     3, 0),
    I('mv_biceps_curl',   3, 1),
    I('mv_triceps_ext',   3, 1),
  ],
};

const UPPER_C: DayTemplate = {
  name: 'Upper C',
  slots: [
    C('mv_horiz_push',    3, 1),
    C('mv_vert_pull',     3, 1),
    C('mv_vert_push',     3, 1),
    I('mv_chest_fly',     3, 2),
    I('mv_lateral_raise', 3, 1),
    I('mv_biceps_curl',   3, 2),
    I('mv_triceps_ext',   3, 2),
  ],
};

const LOWER_A: DayTemplate = {
  name: 'Lower A',
  slots: [
    // Core sits ABOVE the accessories on purpose. It used to be the last slot on
    // the few days that had it, so a time-limited user — capped at 4-5 exercises
    // — never received any direct ab work at all.
    C('mv_squat',         4, 0),
    C('mv_hip_hinge',     3, 0),
    C('mv_lunge',         3, 0),
    I('mv_core_anti_ext', 3, 0),
    I('mv_leg_curl',      3, 0),
    I('mv_calf_raise',    4, 0),
  ],
};

const LOWER_B: DayTemplate = {
  name: 'Lower B',
  slots: [
    C('mv_hip_thrust',    3, 0),
    C('mv_hip_hinge',     4, 1),
    C('mv_squat',         3, 1),
    I('mv_core_flex',     3, 0),
    I('mv_leg_ext',       3, 0),
    I('mv_calf_raise',    4, 1),
  ],
};

const LOWER_C: DayTemplate = {
  name: 'Lower C',
  slots: [
    C('mv_squat',      3, 2),
    C('mv_hip_thrust', 3, 1),
    C('mv_lunge',      3, 1),
    I('mv_leg_curl',   3, 1),
    I('mv_calf_raise', 3, 2),
  ],
};

const PUSH_A: DayTemplate = {
  name: 'Push A',
  slots: [
    C('mv_horiz_push',    4, 0),
    C('mv_incline_push',  3, 0),
    C('mv_vert_push',     3, 0),
    I('mv_chest_fly',     3, 0),
    I('mv_lateral_raise', 3, 0),
    I('mv_triceps_ext',   3, 0),
  ],
};

const PUSH_B: DayTemplate = {
  name: 'Push B',
  slots: [
    C('mv_incline_push',  4, 1),
    C('mv_horiz_push',    3, 1),
    C('mv_vert_push',     3, 1),
    I('mv_chest_fly',     3, 1),
    I('mv_lateral_raise', 3, 1),
    I('mv_triceps_ext',   3, 1),
  ],
};

const PULL_A: DayTemplate = {
  name: 'Pull A',
  slots: [
    C('mv_vert_pull',     4, 0),
    C('mv_horiz_pull',    3, 0),
    I('mv_rear_delt',     3, 0),
    // This slot used to be a SECOND biceps curl — two curl variations in one
    // day, redundant when the day already has two heavy pulls. Core is the
    // better use of it, and gives PPL users their weekly ab work.
    I('mv_core_anti_ext', 3, 0),
    I('mv_biceps_curl',   3, 0),
  ],
};

const PULL_B: DayTemplate = {
  name: 'Pull B',
  slots: [
    C('mv_horiz_pull',   4, 1),
    C('mv_vert_pull',    3, 1),
    I('mv_rear_delt',    3, 1),
    I('mv_biceps_curl',  3, 2),
  ],
};

const LEGS_A: DayTemplate = {
  name: 'Legs A',
  slots: [
    C('mv_squat',         4, 0),
    C('mv_hip_hinge',     3, 0),
    C('mv_lunge',         3, 0),
    I('mv_leg_curl',      3, 0),
    I('mv_calf_raise',    4, 0),
  ],
};

const LEGS_B: DayTemplate = {
  name: 'Legs B',
  slots: [
    C('mv_hip_thrust',    3, 0),
    C('mv_hip_hinge',     4, 1),
    C('mv_squat',         3, 1),
    I('mv_core_flex',     3, 0),
    I('mv_leg_ext',       3, 0),
    I('mv_calf_raise',    4, 1),
  ],
};

const FULL_A: DayTemplate = {
  name: 'Full Body A',
  slots: [
    C('mv_squat',         3, 0),
    C('mv_horiz_push',    3, 0),
    C('mv_hip_hinge',     3, 0),
    C('mv_vert_pull',     3, 0),
    // Lateral raise stays at 5: it is the ONLY direct shoulder work a 2-day
    // full-body user gets, and slot 6 is truncated first. Core lives on Full
    // Body B and D, which have no shoulder slot to displace.
    I('mv_lateral_raise', 3, 0),
    I('mv_core_anti_ext', 3, 0),
    // Slot 7 exists only for lifters who have the time for it. Full body days
    // are four compounds deep, so a 60-minute budget fits six exercises and
    // truncates this away — which is correct, a time-limited lifter should
    // spend every slot on compounds. But a 4-6 day full-body lifter with no
    // time cap was getting ZERO direct triceps work all week (6 fractional
    // sets against a 10-set benchmark) because the two isolation slots always
    // went to core and calves. This fills the gap without touching the
    // carefully-ordered slots above it.
    I('mv_triceps_ext',   2, 0),
  ],
};

const FULL_B: DayTemplate = {
  name: 'Full Body B',
  slots: [
    C('mv_lunge',         3, 0),
    C('mv_incline_push',  3, 0),
    C('mv_horiz_pull',    3, 0),
    C('mv_hip_thrust',    3, 0),
    I('mv_core_flex',     3, 0),
    I('mv_calf_raise',    3, 0),
    I('mv_chest_fly',     2, 0),
  ],
};

const FULL_C: DayTemplate = {
  name: 'Full Body C',
  slots: [
    // Leads with the hinge so that across a truncated 3-day week the posterior
    // chain is trained twice, not zero times.
    C('mv_hip_hinge',     3, 1),
    C('mv_vert_push',     3, 0),
    C('mv_vert_pull',     3, 1),
    C('mv_squat',         3, 1),
    I('mv_lateral_raise', 2, 1),
    I('mv_biceps_curl',   2, 1),
    I('mv_triceps_ext',   2, 1),
  ],
};

const FULL_D: DayTemplate = {
  name: 'Full Body D',
  slots: [
    C('mv_lunge',         3, 1),
    C('mv_horiz_push',    3, 1),
    C('mv_horiz_pull',    3, 1),
    C('mv_hip_thrust',    3, 1),
    I('mv_core_anti_ext', 3, 1),
    I('mv_calf_raise',    3, 1),
    I('mv_biceps_curl',   2, 2),
  ],
};

// Pool ordered by intended session sequence
export const TEMPLATE_POOL: Record<string, DayTemplate[]> = {
  upper_lower:   [UPPER_A, LOWER_A, UPPER_B, LOWER_B, UPPER_C, LOWER_C],
  push_pull_legs:[PUSH_A,  PULL_A,  LEGS_A,  PUSH_B,  PULL_B,  LEGS_B],
  full_body:     [FULL_A,  FULL_B,  FULL_C,  FULL_D],
};

function resolveSplit(splitType: string, daysPerWeek: number): string {
  // Guardrail: PPL below 3 days/week never trains legs in a normal week.
  // Override to full body — the coach shouldn't honor a bad combination.
  if (splitType === 'push_pull_legs' && daysPerWeek < 3) return 'full_body';
  // Any split with no templates resolves to full body HERE rather than at the
  // pool lookup further down, so that splitIsViable() and every downstream
  // check reason about the split the user will actually receive.
  if (splitType !== 'coach_decides' && !TEMPLATE_POOL[splitType]) return 'full_body';
  if (splitType !== 'coach_decides') return splitType;
  if (daysPerWeek <= 3) return 'full_body';
  if (daysPerWeek === 4) return 'upper_lower';
  return 'push_pull_legs';
}

/**
 * How many program days to create. For PPL at 4+ days and Upper/Lower at 5,
 * the full 6-template cycle rotates across weeks (real-world PPL practice) —
 * otherwise "first N templates looped" trains legs 1x/week forever while
 * push gets 2x.
 */
function resolveDayCount(split: string, daysPerWeek: number): number {
  if (split === 'push_pull_legs' && daysPerWeek >= 4) return 6;
  if (split === 'upper_lower'    && daysPerWeek === 5) return 6;
  return daysPerWeek;
}

// ---------------------------------------------------------------------------
// Equipment filtering
// ---------------------------------------------------------------------------

export function inferEquipment(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('barbell') || n.includes('ez-bar') || n.includes('ez bar') || n.includes('ez curl bar')) return 'barbell';
  if (n.includes('dumbbell') || n.includes('kettlebell'))                                                  return 'dumbbell';
  if (n.includes('cable') || n.includes('pulldown') || n.includes('pull-down'))                           return 'cable';
  if (n.includes('machine') || n.includes('smith') ||
      n.includes('leg press') || n.includes('leg curl') || n.includes('leg extension') ||
      n.includes('hack squat') || n.includes('pec deck') || n.includes('chest fly machine') ||
      n.includes('hip abduction') || n.includes('hip adduction'))                                         return 'machine';
  return 'bodyweight';
}

export function fitsEquipment(name: string, userEquip: string, storedEquip?: string | null): boolean {
  const eq = storedEquip ?? inferEquipment(name);
  if (userEquip === 'commercial_gym') return true;
  if (userEquip === 'home_gym_basic') return ['barbell', 'dumbbell', 'bodyweight'].includes(eq);
  if (userEquip === 'bodyweight')     return eq === 'bodyweight';
  return true;
}

// ---------------------------------------------------------------------------
// Injury handling
// ---------------------------------------------------------------------------
// Two layers:
//   1. Movement substitution — swap out whole movement patterns that load the
//      injured area (applied at program generation).
//   2. Name penalties — within a movement, push risky variations to the bottom
//      of the ranking (applied in scoreVariation, so swaps respect them too).

export const INJURY_MOVEMENT_SWAP: Record<string, Record<string, string>> = {
  shoulder:   { mv_vert_push: 'mv_incline_push' },
  lower_back: { mv_hip_hinge: 'mv_leg_curl' },
  knee:       { mv_lunge: 'mv_hip_thrust', mv_leg_ext: 'mv_leg_curl' },
};

const INJURY_NAME_PENALTIES: Record<string, string[]> = {
  shoulder:   ['behind the neck', 'behind neck', 'upright row', 'dip'],
  lower_back: ['good morning', 'deficit', 'barbell squat', 'back squat', 'bent over row', 'bent-over row', 'barbell row'],
  knee:       ['pistol', 'sissy', 'jump', 'deep squat', 'walking lunge'],
  elbow:      ['skull crusher', 'skullcrusher', 'preacher', 'close grip', 'close-grip'],
  wrist:      ['reverse curl', 'wrist'],
  hip:        ['sumo'],
};

// Movements that are isolation work — used to re-derive set/rep params when an
// injury substitution turns a compound slot into an isolation one.
const ISOLATION_MOVEMENTS = new Set([
  'mv_leg_curl', 'mv_leg_ext', 'mv_lateral_raise', 'mv_rear_delt',
  'mv_biceps_curl', 'mv_triceps_ext', 'mv_calf_raise', 'mv_hip_abd',
  'mv_chest_fly', 'mv_shrug', 'mv_forearm',
  // mv_hip_add was missing while its mirror mv_hip_abd was present, so an
  // adduction slot was handed compound sets and rest. movements.ts has always
  // had it as isCompound: false; this list had simply drifted from it.
  'mv_hip_add',
  'mv_core_anti_ext', 'mv_core_flex',
]);

export function parseInjuries(injuries?: string | null): Set<string> {
  return new Set((injuries ?? '').split(',').map(s => s.trim()).filter(Boolean));
}

// ---------------------------------------------------------------------------
// Session time budget → exercise cap (templates are ordered compounds-first)
// ---------------------------------------------------------------------------

export { liftingMinutes };

/**
 * Roughly how long one exercise costs, by goal — the dominant term is rest.
 *
 * Strength rests 210s on compounds against hypertrophy's 150s and fat loss's
 * 90s, so the same clock buys very different numbers of exercises. The old
 * version of this function ignored that and returned a flat count per time
 * tier, which meant a 60-minute strength session was planned to run ~72
 * minutes. The audit (tools/sim/contradiction_audit.ts) flagged 161 such
 * combinations.
 */
/**
 * Estimated seconds for one exercise, computed from the SAME parameters the
 * generator will actually use.
 *
 * The previous version used a hand-tuned minutes-per-exercise table. That table
 * did not know about set-count multipliers, so a beginner strength lifter — whose
 * sets were being cut to 2 — was estimated at 11 min/exercise when the real cost
 * was ~6, and a 45-minute session got filled to 25 minutes. Deriving the estimate
 * from the real numbers makes the cap and the session agree by construction
 * rather than by calibration.
 */
export function exerciseCostSec(
  goal: string | null | undefined,
  experience: string | null | undefined,
  age: number | null | undefined,
  liftMinutes: number | null,
  isCompound: boolean,
): number {
  const gp = GOAL_PARAMS[goal ?? 'general'] ?? GOAL_PARAMS.general;
  const expM = experienceMult(experience ?? 'intermediate');

  const mult  = isCompound ? gp.compoundMult : gp.isolationMult;
  const sets  = Math.max(isCompound ? 3 : 2, Math.round(3 * mult * expM));

  let rest = isCompound ? gp.compoundRest : gp.isolationRest;
  if ((age ?? 0) >= 55) rest = Math.round((rest * 1.2) / 15) * 15;
  const compFloor = goal === 'strength' ? 120 : 90;
  if (liftMinutes != null && liftMinutes <= 30)      rest = Math.min(rest, isCompound ? compFloor : 60);
  else if (liftMinutes != null && liftMinutes <= 45) rest = Math.min(rest, isCompound ? 120 : 75);

  return 45 + sets * (40 + rest);   // 45s setup, 40s per working set
}

export function maxExercisesForMinutes(
  minutes: number | null,
  goal: string | null = null,
  age: number | null = null,
  experience: string | null = null,
): number {
  if (minutes == null) return Number.MAX_SAFE_INTEGER;

  // Templates run roughly 2 compounds per 1 isolation, so weight the average.
  const c = exerciseCostSec(goal, experience, age, minutes, true);
  const i = exerciseCostSec(goal, experience, age, minutes, false);
  const avg = (2 * c + i) / 3;

  const fits = Math.floor((minutes * 60) / avg);

  // Floor of 3 keeps a session worth doing; at 6+ the templates are the binding
  // constraint rather than the clock.
  if (fits >= 6) return Number.MAX_SAFE_INTEGER;
  return Math.max(3, fits);
}


// ---------------------------------------------------------------------------
// Exercise scoring — higher score = better fit for this slot
//
// Principle: equipment match is the primary signal, staple name recognition
// is the secondary boost, niche modifiers are penalized. variantIdx then
// picks the Nth best exercise, so A/B sessions get different quality choices
// rather than alphabetical noise.
// ---------------------------------------------------------------------------

// Recognized staple names per movement — the "first call" exercises a coach writes

/**
 * CANONICAL picks — the variation a coach reaches for first, in priority order.
 *
 * STAPLES (below) is a keyword list: it answers "is this a real version of the
 * movement?" It cannot answer "which one?", because it matches by substring, so
 * "Barbell Hack Squat" and "Barbell Squat" both match 'barbell squat' and score
 * identically. The selection audit found 108 such ties, resolved by whatever
 * order the database happened to return — not a coaching decision.
 *
 * This list breaks those ties explicitly. First entry beats second beats third.
 */
const CANONICAL: Record<string, string[]> = {
  mv_horiz_push:    ['bench press - medium grip', 'barbell bench press', 'dumbbell bench press', 'push-up'],
  mv_incline_push:  ['incline dumbbell press', 'barbell incline bench press', 'incline bench press', 'incline push-up'],
  mv_horiz_pull:    ['bent over barbell row', 'seated cable row', 'bent over two-dumbbell row', 't-bar row'],
  mv_vert_push:     ['barbell shoulder press', 'standing military press', 'dumbbell shoulder press', 'pike push-up'],
  mv_vert_pull:     ['wide-grip lat pulldown', 'front lat pulldown', 'pullups', 'chin-up'],
  mv_squat:         ['barbell squat', 'front barbell squat', 'leg press', 'goblet squat', 'bodyweight squat'],
  mv_hip_hinge:     ['romanian deadlift', 'barbell deadlift', 'stiff-legged', 'glute-ham raise'],
  mv_hip_thrust:    ['barbell hip thrust', 'hip thrust', 'butt lift', 'glute bridge'],
  mv_lunge:         ['barbell lunge', 'dumbbell lunges', 'bodyweight lunge', 'split squat'],
  mv_leg_curl:      ['lying leg curl', 'seated leg curl', 'dumbbell leg curl'],
  mv_leg_ext:       ['leg extensions', 'leg extension'],
  mv_calf_raise:    ['standing calf raises', 'seated calf raise', 'calf raise'],
  mv_biceps_curl:   ['barbell curl', 'dumbbell bicep curl', 'hammer curls', 'preacher curl'],
  mv_triceps_ext:   ['triceps pushdown', 'lying triceps extension', 'triceps dip', 'close-grip bench'],
  mv_chest_fly:     ['dumbbell flyes', 'cable crossover', 'butterfly', 'incline dumbbell flyes'],
  mv_lateral_raise: ['side lateral raise', 'dumbbell lateral raise', 'cable lateral raise'],
  mv_rear_delt:     ['reverse flyes', 'face pull', 'rear delt raise'],
  mv_hip_abd:       ['hip abduction', 'thigh abductor'],
  mv_hip_add:       ['hip adduction', 'thigh adductor'],
  mv_core_anti_ext: ['plank', 'ab roller', 'dead bug'],
  mv_core_flex:     ['crunches', 'hanging leg raise', 'sit-up'],
  mv_carry:         ['farmers walk', 'farmer'],
  mv_rotation:      ['standing cable wood chop', 'cable woodchop', 'russian twist', 'wood chop'],
};

/**
 * Specialty variants that should never beat a canonical lift. These are real
 * exercises with real uses — they simply are not what "the row" means.
 */
const SPECIALTY_PENALTIES = [
  'cambered', 'zercher', 'anderson', 'jefferson', 'sling shot', 'slingshot',
  'board press', 'spoto', 'larsen', 'pin press', 'bradford', 'javelin',
  'kroc', 'meadows', 'seal row', 'pendlay', 'hise', 'jm press', 'tate press',
  'svend', 'sissy', 'hack squat' /* the barbell version, not the machine */,
  // A landmine needs a corner-mounted barbell sleeve. STAPLES used to boost it
  // for rotation work while selection_audit listed it as specialty gear — the
  // two files disagreed, and the audit was right.
  'landmine',
];

/**
 * Accessory exercises the imported dataset files under a compound movement.
 *
 * The importer maps by primary muscle, so anything chest-primary becomes a
 * "horizontal push" — including dumbbell flyes. Same story for shrugs and
 * pullovers landing under "horizontal pull", and glute kickbacks under
 * "hip thrust". 31 of 552 imported exercises are affected.
 *
 * Left alone, a fly could be selected AS the day's press: it would inherit
 * compound sets and 150s rest, and (since sessions now sort compounds first)
 * be promoted to the opening slot. A lifter would open their chest day with
 * flyes and never bench.
 *
 * These stay in the library — they are real exercises and users can pick them
 * deliberately or receive them as swaps. They are simply never what the coach
 * means by "the press" or "the row", so they cannot win a compound slot.
 */
const MISFILED_ACCESSORIES = [
  'fly', 'flye', 'butterfly', 'pec deck', 'crossover', 'pullover',
  'shrug', 'kickback', 'adduction', 'abduction', 'pushdown',
];

/** Movements a novice should not be handed as a main lift. */
const BEGINNER_UNSAFE = [
  'sissy', 'nordic', 'zercher', 'overhead squat', 'z-press', 'z press',
  'pistol', 'shrimp squat', 'dragon flag', 'planche', 'muscle-up', 'muscle up',
  // Behind-the-neck pressing and pulling put the shoulder in maximal external
  // rotation and abduction at load; handstand pressing is a bodyweight overhead
  // press at full bodyweight. Neither belongs in a novice's program.
  'behind the neck', 'behind neck', 'handstand',
  'good morning', 'jefferson', 'anderson',
];

const STAPLES: Record<string, string[]> = {
  mv_horiz_push:    ['barbell bench press', 'dumbbell bench press', 'machine chest press', 'push-up', 'push up', 'chest press'],
  mv_incline_push:  ['incline barbell', 'incline dumbbell', 'incline bench', 'incline machine', 'incline press'],
  mv_horiz_pull:    ['barbell row', 'bent over row', 'bent-over row', 'dumbbell row', 'cable row', 'seated row', 't-bar', 'chest supported row'],
  mv_vert_push:     ['overhead press', 'military press', 'shoulder press', 'arnold', 'ohp'],
  mv_vert_pull:     ['lat pulldown', 'pull-up', 'chin-up', 'chin up', 'pull up', 'pullup', 'pulldown', 'lat pull'],
  mv_squat:         ['barbell squat', 'back squat', 'goblet squat', 'leg press', 'front squat', 'hack squat'],
  mv_hip_hinge:     ['romanian deadlift', 'rdl', 'stiff leg deadlift', 'stiff-leg deadlift', 'deadlift', 'good morning'],
  mv_hip_thrust:    ['hip thrust', 'glute bridge'],
  mv_lunge:         ['lunge', 'split squat', 'bulgarian'],
  mv_leg_curl:      ['leg curl', 'hamstring curl', 'nordic'],
  mv_leg_ext:       ['leg extension'],
  mv_calf_raise:    ['standing calf', 'seated calf', 'calf raise'],
  mv_biceps_curl:   ['barbell curl', 'dumbbell curl', 'cable curl', 'ez-bar curl', 'ez bar curl', 'ez curl', 'preacher curl', 'hammer curl'],
  mv_triceps_ext:   ['pushdown', 'push-down', 'skull crusher', 'overhead tricep', 'tricep extension', 'cable overhead', 'close grip bench', 'dip'],
  mv_chest_fly:     ['fly', 'flye', 'crossover', 'pec deck', 'butterfly'],
  mv_lateral_raise: ['lateral raise', 'side raise', 'side lateral'],
  mv_rear_delt:     ['face pull', 'rear delt fly', 'rear delt raise', 'reverse fly', 'bent-over lateral', 'bent over lateral', 'reverse pec'],
  mv_hip_abd:       ['hip abduction', 'abductor'],
  mv_hip_add:       ['hip adduction', 'adductor'],
  mv_core_anti_ext: ['plank', 'ab wheel', 'ab roller', 'dead bug'],
  mv_core_flex:     ['crunch', 'sit-up', 'sit up', 'leg raise'],
  mv_carry:         ['farmer', 'carry'],
  mv_rotation:      ['woodchop', 'wood chop', 'russian twist', 'cable rotation'],
};

/**
 * How much a user-added exercise is worth relative to the built-in library.
 *
 * Sized to sit BETWEEN the two failure modes:
 *
 *  - Too high, and a user's "Belt Squat Machine" displaces the barbell squat.
 *    Adding an exercise is not a request to make it your main lift.
 *  - Too low, and the feature is decorative: the custom exercise sits in the
 *    library forever and the coach never touches it.
 *
 * At +18 a custom exercise comfortably beats nothing (filling a genuine gap in
 * the user's equipment) and comfortably loses to a canonical lift, which carries
 * a staple bonus (+28) plus a canonical bonus (up to +16) on top of its
 * equipment weight.
 */
export const CUSTOM_BONUS = 18;

export function scoreVariation(
  name: string,
  movementId: string,
  equipment: string,
  experience: string,
  storedEquip?: string | null,
  injuries?: Set<string>,
): number {
  const n  = name.toLowerCase();
  const eq = storedEquip ?? inferEquipment(name);
  let score = 0;

  // ── Injury-aware penalties (push risky variations to the bottom) ─────────
  if (injuries) {
    for (const inj of injuries) {
      for (const kw of INJURY_NAME_PENALTIES[inj] ?? []) {
        if (n.includes(kw)) score -= 30;
      }
    }
  }

  // ── Equipment match (primary signal) ─────────────────────────────────────
  if (equipment === 'commercial_gym') {
    const w: Record<string, number> = { barbell: 40, dumbbell: 36, cable: 32, machine: 26, bodyweight: 8 };
    score += w[eq] ?? 8;
  } else if (equipment === 'home_gym_basic') {
    const w: Record<string, number> = { barbell: 40, dumbbell: 36, bodyweight: 20, cable: 0, machine: 0 };
    score += w[eq] ?? 0;
  } else {
    // bodyweight — only bodyweight exercises remain after fitsEquipment filter
    score += 40;
  }

  // ── Staple name recognition (secondary boost) ─────────────────────────────
  const staples = STAPLES[movementId] ?? [];
  if (staples.some(s => n.includes(s))) score += 28;

  // ── Canonical preference (breaks staple ties deliberately) ────────────────
  // Earlier entries win. Without this, substring staple matching leaves the
  // canonical lift tied with every qualified variant of it.
  const canon = CANONICAL[movementId] ?? [];
  const canonIdx = canon.findIndex(c => n.includes(c));
  if (canonIdx >= 0) score += Math.max(4, 16 - canonIdx * 4);

  // ── Specialty variants never outrank a canonical lift ────────────────────
  for (const kw of SPECIALTY_PENALTIES) {
    if (n.includes(kw)) { score -= 26; break; }
  }

  // ── Misfiled accessories can never win a compound slot ───────────────────
  // Only applied when the slot itself is a compound movement. A cable pushdown
  // filed under triceps extension is exactly right and untouched; the same
  // exercise filed under "vertical pull" is a dataset error and gets buried.
  if (!ISOLATION_MOVEMENTS.has(movementId)) {
    for (const kw of MISFILED_ACCESSORIES) {
      if (n.includes(kw)) { score -= 120; break; }
    }
  }

  // ── Fewer qualifiers wins, all else equal. "Barbell Squat" beats "Barbell
  //    Hack Squat"; the extra words are always narrowing, never the default.
  const words = n.split(/[\s\-]+/).filter(w => w.length > 2).length;
  score -= Math.min(9, Math.max(0, words - 3) * 1.5);

  // ── Niche/awkward modifier penalties ─────────────────────────────────────
  if (n.includes('alternating'))                                            score -= 22;
  if (n.includes('single-arm') || n.includes('one arm') || n.includes('one-arm')) score -= 14;
  if (n.includes('single leg') || n.includes('single-leg'))                score -= 14;
  if (n.includes('floor press'))                                            score -= 14;
  if (n.includes('behind the neck') || n.includes('behind neck'))          score -= 35; // injury risk
  if (n.includes('neck press'))                                             score -= 35;
  // Straight-arm pulldowns are lat isolation masquerading as a vertical pull
  if (n.includes('straight-arm') || n.includes('straight arm'))            score -= 20;
  // Specialty powerlifting variants — legitimate but shouldn't outrank staples
  if (n.includes('chain'))                                                  score -= 30;
  if (n.includes('off pins') || n.includes('from pins'))                   score -= 15;
  if (n.includes('hanging bar') || n.includes('zercher'))                  score -= 15;
  if (n.includes('reverse band'))                                           score -= 20;
  // Olympic-lift derivatives need coaching and don't fit rep-range programming
  if (n.includes('snatch') || n.includes('clean') || n.includes('jerk'))   score -= 30;

  // ── Beginner accessibility ────────────────────────────────────────────────
  if (experience === 'beginner') {
    if (n.includes('snatch') || n.includes('clean') || n.includes('jerk')) score -= 40;
    if (n.includes('pause') || n.includes('tempo'))                        score -= 10;
    // Movements that need coaching, load tolerance, or both. A novice handed a
    // Nordic curl or sissy squat as their main lift is being set up to fail.
    for (const kw of BEGINNER_UNSAFE) {
      if (n.includes(kw)) { score -= 45; break; }
    }
  }

  return score;
}

// ---------------------------------------------------------------------------
// Exercise selection — quality-ranked, not alphabetical
// ---------------------------------------------------------------------------

async function pickVariation(
  movementId: string,
  variantIdx: number,
  equipment: string,
  experience: string,
  owned: Set<string>,
  injuries: Set<string>,
  usedIds?: Set<string>,
): Promise<{ id: string; name: string } | null> {
  const rows = await db
    .select({
      id: variations.id, name: variations.name,
      equipment: variations.equipment, isCustom: variations.isCustom,
    })
    .from(variations)
    .where(eq(variations.movementId, movementId));

  // A CUSTOM exercise skips the equipment check. The user added it, which is a
  // direct statement that they have access to it — stronger evidence than the
  // equipment checklist. Without this, adding "Leg Extension Machine" was
  // filtered straight back out, because fitsOwnedItems parses the NAME and
  // demanded a leg_extension_machine item the user had never ticked.
  const filtered = rows.filter(r =>
    r.isCustom || fitsOwnedItems(r.name, r.equipment ?? inferEquipment(r.name), owned));
  if (filtered.length === 0) return null;

  // Sort by coaching quality score — best exercise first, then A/B variety via variantIdx
  const ranked = filtered
    .map(r => ({
      ...r,
      score: scoreVariation(r.name, movementId, equipment, experience, r.equipment, injuries)
           + (r.isCustom ? CUSTOM_BONUS : 0),
    }))
    // Tie-break: shortest name first. Exercise names are built by adding
    // qualifiers to a base movement, so the shortest tied name is the plainest
    // version — "Push-Up" over "Clock Push-Up". localeCompare last, purely so
    // the result is deterministic rather than dependent on query order.
    .sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name));

  // ── Quality floor ────────────────────────────────────────────────────────
  // If the best available option is genuinely poor, program NOTHING for this
  // slot rather than something bad. The case that motivated this: without a leg
  // extension machine, the only quad-isolation option in the library is the
  // sissy squat — a knee-intensive advanced movement that was being handed to
  // beginners. A coach in that situation adds another squat or lunge set; they
  // do not prescribe sissy squats. The slot skips and the day stays valid
  // because quad isolation is optional when squats and lunges are present.
  //
  // A negative score means the penalties (specialty, beginner-unsafe, injury)
  // outweighed the equipment match, which is the definition of a bad fit.
  const acceptable = ranked.filter(r => r.score >= 0);
  if (acceptable.length === 0) return null;

  // Never program the same exercise twice in one day. If every candidate is
  // already used (tiny equipment pools), skip the slot instead of duplicating.
  for (let i = 0; i < acceptable.length; i++) {
    const candidate = acceptable[(variantIdx + i) % acceptable.length];
    if (!usedIds?.has(candidate.id)) return candidate;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Ghost weight — most recent actual weight for this variation
// ---------------------------------------------------------------------------

export async function getLastWeightForVariation(variationId: string): Promise<number> {
  const rows = await db
    .select({ actualWeight: sets.actualWeight })
    .from(sets)
    .innerJoin(exercisesInSession, eq(sets.exerciseInSessionId, exercisesInSession.id))
    .innerJoin(sessions, eq(exercisesInSession.sessionId, sessions.id))
    .where(
      and(
        eq(exercisesInSession.variationId, variationId),
        isNotNull(sets.actualWeight),
      )
    )
    .orderBy(desc(sessions.startedAt))
    .limit(1);

  return rows[0]?.actualWeight ?? 0;
}

// ---------------------------------------------------------------------------
// Generate program
// ---------------------------------------------------------------------------


/**
 * Can this split actually be built with the equipment the user owns?
 *
 * `resolveSplit` already blocks one bad combination (PPL below 3 days never
 * trains legs). This catches the other kind: a split the user's EQUIPMENT can't
 * fill. A bodyweight-only lifter who explicitly picks Push/Pull/Legs got a pull
 * day with a single exercise — every horizontal-row variation needs something to
 * anchor to, and the 6-day PPL cycle then splits the tiny remaining pull pool
 * across two days.
 *
 * A coach with only a pull-up bar would not run PPL; they would run full body.
 * The split is a preference, but an unbuildable one gets overridden and the
 * reason is the user's equipment, not their choice.
 *
 * Counts DISTINCT movements per template day, since one variation cannot be
 * programmed twice in a day.
 */
async function splitIsViable(
  split: string,
  owned: Set<string>,
  equipment: string,
  experience: string,
  injuries: Set<string>,
): Promise<boolean> {
  const templates = TEMPLATE_POOL[split] ?? [];
  if (templates.length === 0) return false;

  const rows = await db
    .select({ name: variations.name, equipment: variations.equipment, movementId: variations.movementId })
    .from(variations);

  // Which movements have at least one acceptable variation for this user?
  const fillable = new Set<string>();
  for (const r of rows) {
    if (!fitsOwnedItems(r.name, r.equipment ?? inferEquipment(r.name), owned)) continue;
    if (scoreVariation(r.name, r.movementId ?? '', equipment, experience, r.equipment, injuries) < 0) continue;
    fillable.add(r.movementId ?? '');
  }

  // Every template day must be able to reach 2 distinct movements.
  return templates.every(t => {
    const distinct = new Set(t.slots.map(s => s.movementId).filter(m => fillable.has(m)));
    return distinct.size >= 2;
  });
}

export async function generateProgramForProfile(
  profile: Omit<UserProfile, 'activeProgramId'>,
  previousProgramId?: string | null,
): Promise<string> {
  const owned      = itemsForProfile(profile.equipment, profile.equipmentItems);
  const injuries   = parseInjuries(profile.injuries);
  const expMult    = experienceMult(profile.experience);
  const goalParams = GOAL_PARAMS[profile.goal] ?? GOAL_PARAMS['general'];

  // Resolve the split, then verify the user's equipment can actually fill it.
  // Full body is the fallback because its templates spread across every pattern,
  // so a thin equipment pool still produces complete days.
  let split = resolveSplit(profile.splitType, profile.daysPerWeek);
  if (!(await splitIsViable(split, owned, profile.equipment, profile.experience, injuries))) {
    split = 'full_body';
  }
  const pool       = TEMPLATE_POOL[split] ?? TEMPLATE_POOL['full_body'];
  const maxEx      = maxExercisesForMinutes(liftingMinutes(profile), profile.goal, profile.age, profile.experience);

  // End the previous program if one exists
  if (previousProgramId) {
    await db.update(programs)
      .set({ endedAt: new Date() })
      .where(eq(programs.id, previousProgramId));
  }

  const programId = randomUUID();
  await db.insert(programs).values({
    id:          programId,
    name:        `${split.replace(/_/g, ' ')} — ${profile.goal}`,
    daysPerWeek: profile.daysPerWeek,
    splitType:   split,
    goal:        profile.goal,
    experience:  profile.experience,
    equipment:   profile.equipment,
    createdAt:   new Date(),
  });

  // Take templates for the cycle length, cycling through pool if needed
  const dayCount = resolveDayCount(split, profile.daysPerWeek);
  const dayTemplates = Array.from(
    { length: dayCount },
    (_, i) => pool[i % pool.length],
  );

  for (let dayIdx = 0; dayIdx < dayTemplates.length; dayIdx++) {
    const template = dayTemplates[dayIdx];
    const dayId    = randomUUID();

    await db.insert(programDays).values({
      id:        dayId,
      programId,
      name:      template.name,
      dayIndex:  dayIdx,
    });

    const usedIds = new Set<string>();
    // Rows are collected rather than inserted immediately, because an injury
    // substitution can change whether a slot is compound — and that changes
    // where it belongs in the session. See the sort below.
    const dayRows: Array<{
      variationId: string; isCompound: boolean; plannedSets: number;
      repRangeMin: number; repRangeMax: number; restSeconds: number;
    }> = [];
    for (const slot of template.slots.slice(0, maxEx)) {
      // Injury substitutions — replace movements that load the injured area
      let movementId = slot.movementId;
      for (const inj of injuries) {
        const sub = INJURY_MOVEMENT_SWAP[inj]?.[movementId];
        if (sub) movementId = sub;
      }
      // A substitution can turn a compound slot into isolation work
      const isCompound = ISOLATION_MOVEMENTS.has(movementId) ? false : slot.isCompound;

      const variation = await pickVariation(movementId, slot.variantIdx, profile.equipment, profile.experience, owned, injuries, usedIds);
      if (!variation) continue;
      usedIds.add(variation.id);

      const mult    = isCompound ? goalParams.compoundMult : goalParams.isolationMult;
      // Compounds floor at 3 sets. The goal multiplier and the experience
      // multiplier used to compound (strength 0.9 x beginner 0.75 = 0.675),
      // producing 2 sets of bench press for a novice — below Starting Strength,
      // 5x5, and every other standard novice protocol. Isolation work can
      // legitimately sit at 2.
      const floorSets = isCompound ? 3 : 2;
      const numSets = Math.max(floorSets, Math.round(slot.baseSets * mult * expMult));
      const repMin  = isCompound ? goalParams.compoundReps[0] : goalParams.isolationReps[0];
      const repMax  = isCompound ? goalParams.compoundReps[1] : goalParams.isolationReps[1];
      let   rest    = isCompound ? goalParams.compoundRest    : goalParams.isolationRest;

      // Older lifters recover slower between hard sets — modest evidence-based
      // rest bump at 55+ (applied before any time-budget compression).
      if ((profile.age ?? 0) >= 55) rest = Math.round((rest * 1.2) / 15) * 15;

      // Time-crunch rest compression — an exercise cap alone still overruns a
      // 30-min budget when compounds rest 150-210s. Trading rest for density
      // is the standard coaching move under time constraints. Strength work
      // keeps a 120s floor (fewer sets, so it still fits the budget).
      // Must be the LIFTING budget, not the total. A 60-min user with cardio
      // "inside my time" only has ~45 min to lift, and reading 60 here meant
      // no compression was applied and the session overran.
      const mins = liftingMinutes(profile);
      const compFloor = profile.goal === 'strength' ? 120 : 90;
      if (mins != null && mins <= 30)      rest = Math.min(rest, isCompound ? compFloor : 60);
      else if (mins != null && mins <= 45) rest = Math.min(rest, isCompound ? 120 : 75);

      dayRows.push({
        variationId: variation.id,
        isCompound,
        plannedSets: numSets,
        repRangeMin: repMin,
        repRangeMax: repMax,
        restSeconds: rest,
      });
    }

    // ── Compounds before isolation ──────────────────────────────────────────
    // The templates are already ordered this way, so for most users this sort
    // changes nothing. It matters after an injury substitution: a lower-back
    // injury turns the hip hinge into a leg curl, and the leg curl inherits the
    // hinge's early slot. The user then squatted AFTER a hamstring isolation —
    // pre-fatigued for the heaviest lift of the day, which is the exact thing
    // exercise order is supposed to prevent.
    //
    // Array.prototype.sort is stable (guaranteed since ES2019), so this is a
    // partition: compounds keep their relative order, isolation keeps its, and
    // only a displaced isolation actually moves.
    dayRows.sort((a, b) => Number(b.isCompound) - Number(a.isCompound));

    for (let i = 0; i < dayRows.length; i++) {
      const r = dayRows[i];
      await db.insert(programExercises).values({
        id:           randomUUID(),
        programDayId: dayId,
        variationId:  r.variationId,
        orderIndex:   i,
        plannedSets:  r.plannedSets,
        repRangeMin:  r.repRangeMin,
        repRangeMax:  r.repRangeMax,
        restSeconds:  r.restSeconds,
      });
    }
  }

  return programId;
}

// ---------------------------------------------------------------------------
// Shared loader — program day rows → PlanExercise[] with progression applied
// ---------------------------------------------------------------------------

async function loadPlanExercises(programDayId: string): Promise<PlanExercise[]> {
  // Intake baselines seed ghost weights for barbell lifts with no history yet
  const profile = await getProfile();
  const baselines = {
    squat:    profile?.baselineSquat    ?? null,
    bench:    profile?.baselineBench    ?? null,
    deadlift: profile?.baselineDeadlift ?? null,
  };

  const deload = isDeloadWeek(profile);

  const exRows = await db
    .select({
      variationId:   programExercises.variationId,
      variationName: variations.name,
      movementId:    variations.movementId,
      plannedSets:   programExercises.plannedSets,
      repRangeMin:   programExercises.repRangeMin,
      repRangeMax:   programExercises.repRangeMax,
      restSeconds:   programExercises.restSeconds,
      orderIndex:    programExercises.orderIndex,
      isCompound:    movements.isCompound,
      equipment:     variations.equipment,
      isBilateral:   variations.isBilateral,
    })
    .from(programExercises)
    .innerJoin(variations, eq(programExercises.variationId, variations.id))
    .innerJoin(movements, eq(variations.movementId, movements.id))
    .where(eq(programExercises.programDayId, programDayId))
    .orderBy(programExercises.orderIndex);

  return Promise.all(
    exRows.map(async ex => {
      const baseline = baselineFor(ex.movementId, ex.variationName, baselines);
      const prog = await getProgression(ex.variationId, ex.repRangeMin, ex.repRangeMax, ex.movementId, baseline, profile?.experience ?? null);
      return {
        variationId:   ex.variationId,
        name:          ex.variationName,
        muscleGroup:   MUSCLE_LABEL[ex.movementId] ?? 'MUSCLE',
        muscleColor:   MUSCLE_COLOR[ex.movementId] ?? '#888888',
        plannedSets:   deload ? Math.max(2, Math.round(ex.plannedSets * DELOAD_SETS_MULT)) : ex.plannedSets,
        plannedWeight: deload ? Math.round(prog.weight * DELOAD_WEIGHT_MULT / 5) * 5 : prog.weight,
        plannedReps:   prog.targetReps,
        repRangeMin:   ex.repRangeMin,
        repRangeMax:   ex.repRangeMax,
        restSeconds:   ex.restSeconds,
        movementId:    ex.movementId,
        isCompound:    !!ex.isCompound,
        orderIndex:    ex.orderIndex,
        equipment:     ex.equipment ?? inferEquipment(ex.variationName),
        isBilateral:   !!ex.isBilateral,
        rirTarget:     targetRir(profile?.goal ?? 'general', !!ex.isCompound, profile?.experience, deload).label,
        lastSummary:   prog.lastSummary,
        coachNote:     deload ? 'Deload week — lighter and shorter on purpose. Leave reps in the tank.' : prog.coachNote,
      };
    }),
  );
}

// ---------------------------------------------------------------------------
// Get next session in the program sequence
// ---------------------------------------------------------------------------

export async function getNextSession(programId: string): Promise<WorkoutPlan | null> {
  const days = await db
    .select()
    .from(programDays)
    .where(eq(programDays.programId, programId))
    .orderBy(programDays.dayIndex);

  if (days.length === 0) return null;

  const dayIds = days.map(d => d.id);

  // Find the most recent completed session that belongs to this program
  const allCompleted = await db
    .select({ programDayId: sessions.programDayId, startedAt: sessions.startedAt })
    .from(sessions)
    .where(isNotNull(sessions.completedAt))
    .orderBy(desc(sessions.startedAt));

  const lastProgramSession = allCompleted.find(
    s => s.programDayId != null && dayIds.includes(s.programDayId),
  );

  let nextDayIndex = 0;
  if (lastProgramSession?.programDayId) {
    const lastIdx = days.findIndex(d => d.id === lastProgramSession.programDayId);
    if (lastIdx !== -1) nextDayIndex = (lastIdx + 1) % days.length;
  }

  const nextDay = days[nextDayIndex];

  const exercises = await loadPlanExercises(nextDay.id);
  const c = await buildCardio(exercises);
  return {
    programDayId: nextDay.id,
    sessionName:  nextDay.name,
    exercises,
    cardio:       c.cardio,
    cardioAlts:   c.alts,
  };
}

// ---------------------------------------------------------------------------
// List all days in a program (for the backfill session picker)
// ---------------------------------------------------------------------------

export async function getProgramDays(
  programId: string,
): Promise<Array<{ id: string; name: string; dayIndex: number }>> {
  const days = await db
    .select({ id: programDays.id, name: programDays.name, dayIndex: programDays.dayIndex })
    .from(programDays)
    .where(eq(programDays.programId, programId))
    .orderBy(programDays.dayIndex);
  return days;
}

// ---------------------------------------------------------------------------
// Load the exercises for a specific program day (used when backfilling)
// ---------------------------------------------------------------------------

export async function getSessionForDay(programDayId: string): Promise<WorkoutPlan | null> {
  const dayRows = await db
    .select({ name: programDays.name })
    .from(programDays)
    .where(eq(programDays.id, programDayId))
    .limit(1);

  if (dayRows.length === 0) return null;

  const exercises = await loadPlanExercises(programDayId);
  const c = await buildCardio(exercises);
  return {
    programDayId,
    sessionName: dayRows[0].name,
    exercises,
    cardio:      c.cardio,
    cardioAlts:  c.alts,
  };
}

/**
 * Every variation, for equipment-gap detection at intake. Kept here because
 * db/gaps.ts is deliberately pure (no database) so it can be unit-tested.
 */
export async function allVariationsForGapCheck(): Promise<Array<{
  name: string; equipment: string | null; movementId: string | null;
}>> {
  const rows = await db
    .select({ name: variations.name, equipment: variations.equipment, movementId: variations.movementId })
    .from(variations);
  return rows.map(r => ({ name: r.name ?? '', equipment: r.equipment ?? null, movementId: r.movementId ?? null }));
}
