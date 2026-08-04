/**
 * Swap logic — suggest replacement exercises and apply the swap to session / program.
 *
 * Suggestions: same primaryMuscle as original movement, equipment-filtered,
 * scored by the same quality system used at program generation.
 * Same-movementId exercises get a proximity bonus so exact-pattern matches rank first.
 *
 * Rep range inheritance:
 *   same type (compound↔compound or isolation↔isolation) → keep existing range
 *   type changes → recalculate from GOAL_PARAMS for the replacement type
 */

import { db } from './client';
import { variations, movements, exercisesInSession, sets, programExercises } from './schema';
import { eq, and, isNull } from 'drizzle-orm';
import {
  inferEquipment,
  scoreVariation,
  parseInjuries,
  INJURY_MOVEMENT_SWAP,
  MUSCLE_LABEL,
  MUSCLE_COLOR,
  GOAL_PARAMS,
} from './program';
import { itemsForProfile, fitsOwnedItems } from './equipmentCatalog';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SwapSuggestion {
  variationId:  string;
  name:         string;
  movementId:   string;
  isCompound:   boolean;
  muscleGroup:  string;
  muscleColor:  string;
  equipLabel:   string;  // "BARBELL" | "DUMBBELL" | "CABLE" | "MACHINE" | "BODYWEIGHT"
}

// ---------------------------------------------------------------------------
// Rep range logic
// ---------------------------------------------------------------------------

/**
 * Rest and set count for a swapped-in exercise.
 *
 * Rep range was being updated on a swap but rest and sets were not — so
 * swapping a barbell squat for a leg extension kept the squat's 150-second
 * rest, and swapping the other way left a heavy compound resting 75 seconds.
 * Both are wrong, and the second is the dangerous direction.
 */
export function calcSwapRestAndSets(
  replacementIsCompound: boolean,
  originalSets:          number,
  originalIsCompound:    boolean,
  goal:                  string,
  age:                   number | null,
  sessionMinutes:        number | null,
): { restSeconds: number; sets: number } {
  const gp = GOAL_PARAMS[goal] ?? GOAL_PARAMS['general'];

  let rest = replacementIsCompound ? gp.compoundRest : gp.isolationRest;
  if ((age ?? 0) >= 55) rest = Math.round((rest * 1.2) / 15) * 15;

  // Same time-crunch compression the generator applies, so a swapped exercise
  // doesn't silently blow the session budget.
  const compFloor = goal === 'strength' ? 120 : 90;
  if (sessionMinutes != null && sessionMinutes <= 30)      rest = Math.min(rest, replacementIsCompound ? compFloor : 60);
  else if (sessionMinutes != null && sessionMinutes <= 45) rest = Math.min(rest, replacementIsCompound ? 120 : 75);

  // Set count only changes when the exercise TYPE changes. Swapping one
  // compound for another keeps whatever the slot was calibrated to.
  let sets = originalSets;
  if (originalIsCompound !== replacementIsCompound) {
    sets = replacementIsCompound ? Math.max(3, originalSets) : Math.max(2, originalSets - 1);
  }

  return { restSeconds: rest, sets };
}

export function calcSwapRepRange(
  originalIsCompound:     boolean,
  replacementIsCompound:  boolean,
  originalRepMin:         number,
  originalRepMax:         number,
  goal:                   string,
): [number, number] {
  // Same movement type → inherit the slot's existing range (already calibrated for goal)
  if (originalIsCompound === replacementIsCompound) {
    return [originalRepMin, originalRepMax];
  }
  // Type changed → recalculate from goal params
  const params = GOAL_PARAMS[goal] ?? GOAL_PARAMS['general'];
  return replacementIsCompound ? params.compoundReps : params.isolationReps;
}

// ---------------------------------------------------------------------------
// Get suggestions
// ---------------------------------------------------------------------------

/**
 * How many alternatives the swap sheet offers.
 *
 * Exported so tests assert against the real value instead of a remembered one —
 * the simulator carried a hardcoded 15 while this was 25, and reported 100
 * failures a run for a disagreement that was never a bug.
 *
 * Worth revisiting: a coach asked "the machine's taken, what else?" names three
 * or four options, not twenty-five. This is scroll fatigue mid-workout.
 */
export const MAX_SWAP_SUGGESTIONS = 25;

export async function getSuggestedSwaps(
  movementId:         string,
  currentVariationId: string,
  equipment:          string,
  experience:         string,
  equipmentItems?:    string | null,
  injuries?:          string | null,
  excludeVariationIds?: string[],  // everything already in today's session
): Promise<SwapSuggestion[]> {
  const owned      = itemsForProfile(equipment, equipmentItems);
  const injurySet  = parseInjuries(injuries);
  // Exclude the current exercise AND anything else already programmed today —
  // suggestions match on primary muscle, so without this a chin-up swap can
  // suggest the exact row that's two exercises later in the same session.
  const excluded   = new Set([currentVariationId, ...(excludeVariationIds ?? [])]);
  // Resolve the primary muscle of the movement being swapped
  const mvRows = await db
    .select({ primaryMuscle: movements.primaryMuscle })
    .from(movements)
    .where(eq(movements.id, movementId));

  if (mvRows.length === 0) return [];
  const { primaryMuscle } = mvRows[0];

  // All variations whose movement trains the same primary muscle
  const rows = await db
    .select({
      variationId: variations.id,
      name:        variations.name,
      movementId:  variations.movementId,
      isCompound:  movements.isCompound,
      storedEquip: variations.equipment,
    })
    .from(variations)
    .innerJoin(movements, eq(variations.movementId, movements.id))
    .where(eq(movements.primaryMuscle, primaryMuscle));

  // Movements the user's injuries rule out entirely (same map the generator uses)
  const bannedMovements = new Set<string>();
  for (const inj of injurySet) {
    for (const mv of Object.keys(INJURY_MOVEMENT_SWAP[inj] ?? {})) bannedMovements.add(mv);
  }

  // Filter: exclude in-session exercises, injury-banned movements, and
  // anything the user's equipment can't support
  const candidates = rows.filter(
    r => !excluded.has(r.variationId)
      && !bannedMovements.has(r.movementId)
      && fitsOwnedItems(r.name, r.storedEquip ?? inferEquipment(r.name), owned),
  );

  // Score: base quality score + proximity bonus for same movementId (exact pattern match first)
  const scored = candidates.map(r => {
    const base      = scoreVariation(r.name, r.movementId, equipment, experience, r.storedEquip, injurySet);
    const proximity = r.movementId === movementId ? 15 : 0;
    const equipType = r.storedEquip ?? inferEquipment(r.name);
    return {
      variationId: r.variationId,
      name:        r.name,
      movementId:  r.movementId,
      isCompound:  !!r.isCompound,
      muscleGroup: MUSCLE_LABEL[r.movementId] ?? 'MUSCLE',
      muscleColor: MUSCLE_COLOR[r.movementId] ?? '#888888',
      equipLabel:  equipType.toUpperCase(),
      _score:      base + proximity,
    };
  });

  const ranked = scored.sort((a, b) => b._score - a._score || a.name.localeCompare(b.name));

  // Equipment diversity: barbell variants score highest and were filling the
  // entire list — cap each equipment type so dumbbell/cable/machine options
  // ("Dumbbell RDL", "Dumbbell Curl") actually surface.
  const PER_EQUIP_CAP = 5;
  const perEquip: Record<string, number> = {};
  const diverse: typeof ranked = [];
  const overflow: typeof ranked = [];
  for (const s of ranked) {
    if ((perEquip[s.equipLabel] ?? 0) < PER_EQUIP_CAP) {
      perEquip[s.equipLabel] = (perEquip[s.equipLabel] ?? 0) + 1;
      diverse.push(s);
    } else {
      overflow.push(s);
    }
  }

  return [...diverse, ...overflow]
    .slice(0, MAX_SWAP_SUGGESTIONS)
    .map(({ _score, ...rest }) => rest);
}

// ---------------------------------------------------------------------------
// Apply session-only swap
// ---------------------------------------------------------------------------

export async function applySessionSwap(
  exerciseInSessionId: string,
  originalVariationId: string,
  newVariationId:      string,
  newRepMin:           number,
  newWeight:           number,
): Promise<void> {
  // Re-point the exercises_in_session row and record what was swapped from
  await db
    .update(exercisesInSession)
    .set({
      variationId:            newVariationId,
      swappedFromVariationId: originalVariationId,
    })
    .where(eq(exercisesInSession.id, exerciseInSessionId));

  // Update only uncompleted sets (actualWeight IS NULL = not yet logged)
  await db
    .update(sets)
    .set({
      plannedReps:   newRepMin,
      plannedWeight: newWeight > 0 ? newWeight : null,
    })
    .where(
      and(
        eq(sets.exerciseInSessionId, exerciseInSessionId),
        isNull(sets.actualWeight),
      ),
    );
}

// ---------------------------------------------------------------------------
// Apply permanent program swap
// ---------------------------------------------------------------------------

export async function applyProgramSwap(
  programDayId:   string,
  orderIndex:     number,
  newVariationId: string,
  newRepMin:      number,
  newRepMax:      number,
  /** Rest and sets for the replacement — omitted leaves the old values, which
   *  was the bug: a leg extension inherited a barbell squat's 150s rest. */
  newRest?:       number,
  newSets?:       number,
): Promise<void> {
  await db
    .update(programExercises)
    .set({
      variationId: newVariationId,
      repRangeMin: newRepMin,
      repRangeMax: newRepMax,
      ...(newRest != null ? { restSeconds: newRest } : {}),
      ...(newSets != null ? { plannedSets:  newSets } : {}),
    })
    .where(
      and(
        eq(programExercises.programDayId, programDayId),
        eq(programExercises.orderIndex, orderIndex),
      ),
    );
}
