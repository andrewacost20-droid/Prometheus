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
  lastSummary:   string | null; // e.g. "135 lbs × 8, 8, 7 · Hard"
  coachNote:     string | null; // progression reasoning shown to the user
}

export interface WorkoutPlan {
  programDayId: string;
  sessionName:  string;
  exercises:    PlanExercise[];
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
    I('mv_lateral_raise', 3, 1),
    I('mv_biceps_curl',   3, 2),
    I('mv_triceps_ext',   3, 2),
  ],
};

const LOWER_A: DayTemplate = {
  name: 'Lower A',
  slots: [
    C('mv_squat',      4, 0),  // squat
    C('mv_hip_hinge',  3, 0),  // RDL
    C('mv_lunge',      3, 0),
    I('mv_leg_curl',   3, 0),
    I('mv_calf_raise', 4, 0),
  ],
};

const LOWER_B: DayTemplate = {
  name: 'Lower B',
  slots: [
    C('mv_hip_thrust', 3, 0),  // hip thrust
    C('mv_hip_hinge',  4, 1),  // deadlift / different hinge
    C('mv_squat',      3, 1),  // different squat variation
    I('mv_leg_ext',    3, 0),
    I('mv_calf_raise', 4, 1),
    I('mv_core_anti_ext', 2, 0),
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
    I('mv_lateral_raise', 3, 1),
    I('mv_triceps_ext',   3, 1),
  ],
};

const PULL_A: DayTemplate = {
  name: 'Pull A',
  slots: [
    C('mv_vert_pull',    4, 0),
    C('mv_horiz_pull',   3, 0),
    I('mv_rear_delt',    3, 0),
    I('mv_biceps_curl',  3, 0),
    I('mv_biceps_curl',  3, 1),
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
    C('mv_squat',      4, 0),
    C('mv_hip_hinge',  3, 0),
    C('mv_lunge',      3, 0),
    I('mv_leg_curl',   3, 0),
    I('mv_calf_raise', 4, 0),
  ],
};

const LEGS_B: DayTemplate = {
  name: 'Legs B',
  slots: [
    C('mv_hip_thrust', 3, 0),
    C('mv_hip_hinge',  4, 1),
    C('mv_squat',      3, 1),
    I('mv_leg_ext',    3, 0),
    I('mv_calf_raise', 4, 1),
    I('mv_core_anti_ext', 2, 0),
  ],
};

const FULL_A: DayTemplate = {
  name: 'Full Body A',
  slots: [
    C('mv_squat',         3, 0),
    C('mv_horiz_push',    3, 0),
    C('mv_vert_pull',     3, 0),
    C('mv_hip_hinge',     3, 0),
    I('mv_lateral_raise', 2, 0),
    I('mv_biceps_curl',   2, 0),
  ],
};

const FULL_B: DayTemplate = {
  name: 'Full Body B',
  slots: [
    C('mv_hip_thrust',    3, 0),
    C('mv_incline_push',  3, 0),
    C('mv_horiz_pull',    3, 0),
    C('mv_lunge',         3, 0),
    I('mv_calf_raise',    3, 0),
    I('mv_core_anti_ext', 2, 0),
  ],
};

const FULL_C: DayTemplate = {
  name: 'Full Body C',
  slots: [
    C('mv_squat',         3, 1),
    C('mv_vert_push',     3, 0),
    C('mv_vert_pull',     3, 1),
    C('mv_hip_hinge',     3, 1),
    I('mv_lateral_raise', 2, 1),
    I('mv_biceps_curl',   2, 1),
  ],
};

const FULL_D: DayTemplate = {
  name: 'Full Body D',
  slots: [
    C('mv_lunge',         3, 1),
    C('mv_horiz_push',    3, 1),
    C('mv_horiz_pull',    3, 1),
    C('mv_hip_thrust',    3, 1),
    I('mv_calf_raise',    3, 1),
    I('mv_core_flex',     2, 0),
  ],
};

// Pool ordered by intended session sequence
const TEMPLATE_POOL: Record<string, DayTemplate[]> = {
  upper_lower:   [UPPER_A, LOWER_A, UPPER_B, LOWER_B, UPPER_C, LOWER_C],
  push_pull_legs:[PUSH_A,  PULL_A,  LEGS_A,  PUSH_B,  PULL_B,  LEGS_B],
  full_body:     [FULL_A,  FULL_B,  FULL_C,  FULL_D],
};

function resolveSplit(splitType: string, daysPerWeek: number): string {
  // Guardrail: PPL below 3 days/week never trains legs in a normal week.
  // Override to full body — the coach shouldn't honor a bad combination.
  if (splitType === 'push_pull_legs' && daysPerWeek < 3) return 'full_body';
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
  'mv_core_anti_ext', 'mv_core_flex',
]);

export function parseInjuries(injuries?: string | null): Set<string> {
  return new Set((injuries ?? '').split(',').map(s => s.trim()).filter(Boolean));
}

// ---------------------------------------------------------------------------
// Session time budget → exercise cap (templates are ordered compounds-first)
// ---------------------------------------------------------------------------

export function maxExercisesForMinutes(minutes: number | null): number {
  if (minutes == null || minutes >= 75) return Number.MAX_SAFE_INTEGER;
  if (minutes >= 60) return 5;
  if (minutes >= 45) return 4;
  return 3;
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
  mv_lateral_raise: ['lateral raise', 'side raise', 'side lateral'],
  mv_rear_delt:     ['face pull', 'rear delt fly', 'rear delt raise', 'reverse fly', 'bent-over lateral', 'bent over lateral', 'reverse pec'],
  mv_hip_abd:       ['hip abduction', 'abductor'],
  mv_hip_add:       ['hip adduction', 'adductor'],
  mv_core_anti_ext: ['plank', 'ab wheel', 'ab roller', 'dead bug'],
  mv_core_flex:     ['crunch', 'sit-up', 'sit up', 'leg raise'],
  mv_carry:         ['farmer', 'carry'],
  mv_rotation:      ['woodchop', 'landmine', 'cable rotation'],
};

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
    if (n.includes('z-press') || n.includes('overhead squat'))             score -= 22;
    if (n.includes('snatch') || n.includes('clean') || n.includes('jerk')) score -= 40;
    if (n.includes('pause') || n.includes('tempo'))                        score -= 10;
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
    .select({ id: variations.id, name: variations.name, equipment: variations.equipment })
    .from(variations)
    .where(eq(variations.movementId, movementId));

  const filtered = rows.filter(r => fitsOwnedItems(r.name, r.equipment ?? inferEquipment(r.name), owned));
  if (filtered.length === 0) return null;

  // Sort by coaching quality score — best exercise first, then A/B variety via variantIdx
  const ranked = filtered
    .map(r => ({ ...r, score: scoreVariation(r.name, movementId, equipment, experience, r.equipment, injuries) }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)); // tie-break by name for determinism

  // Never program the same exercise twice in one day. If every candidate is
  // already used (tiny equipment pools), skip the slot instead of duplicating.
  for (let i = 0; i < ranked.length; i++) {
    const candidate = ranked[(variantIdx + i) % ranked.length];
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

export async function generateProgramForProfile(
  profile: Omit<UserProfile, 'activeProgramId'>,
  previousProgramId?: string | null,
): Promise<string> {
  const split      = resolveSplit(profile.splitType, profile.daysPerWeek);
  const pool       = TEMPLATE_POOL[split] ?? TEMPLATE_POOL['full_body'];
  const goalParams = GOAL_PARAMS[profile.goal] ?? GOAL_PARAMS['general'];
  const expMult    = experienceMult(profile.experience);
  const owned      = itemsForProfile(profile.equipment, profile.equipmentItems);
  const injuries   = parseInjuries(profile.injuries);
  const maxEx      = maxExercisesForMinutes(profile.sessionMinutes ?? null);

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

    let orderIndex = 0;
    const usedIds = new Set<string>();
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
      const numSets = Math.max(2, Math.round(slot.baseSets * mult * expMult));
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
      const mins = profile.sessionMinutes ?? null;
      const compFloor = profile.goal === 'strength' ? 120 : 90;
      if (mins != null && mins <= 30)      rest = Math.min(rest, isCompound ? compFloor : 60);
      else if (mins != null && mins <= 45) rest = Math.min(rest, isCompound ? 120 : 75);

      await db.insert(programExercises).values({
        id:           randomUUID(),
        programDayId: dayId,
        variationId:  variation.id,
        orderIndex:   orderIndex++,
        plannedSets:  numSets,
        repRangeMin:  repMin,
        repRangeMax:  repMax,
        restSeconds:  rest,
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
        plannedSets:   ex.plannedSets,
        plannedWeight: prog.weight,
        plannedReps:   prog.targetReps,
        repRangeMin:   ex.repRangeMin,
        repRangeMax:   ex.repRangeMax,
        restSeconds:   ex.restSeconds,
        movementId:    ex.movementId,
        isCompound:    !!ex.isCompound,
        orderIndex:    ex.orderIndex,
        equipment:     ex.equipment ?? inferEquipment(ex.variationName),
        isBilateral:   !!ex.isBilateral,
        lastSummary:   prog.lastSummary,
        coachNote:     prog.coachNote,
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

  return {
    programDayId: nextDay.id,
    sessionName:  nextDay.name,
    exercises:    await loadPlanExercises(nextDay.id),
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

  return {
    programDayId,
    sessionName: dayRows[0].name,
    exercises:   await loadPlanExercises(programDayId),
  };
}
