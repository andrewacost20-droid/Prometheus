/**
 * Exercise library browsing and custom exercises.
 *
 * Two gaps this closes:
 *
 *  1. The user could only ever see the exercises the coach had programmed.
 *     There was no way to look one up, compare options, or find out what the
 *     app even knows about. Every competing app has a browsable library.
 *
 *  2. No custom exercises. If a gym has a machine the library doesn't list, the
 *     user was stuck. Strong allows unlimited custom exercises; it is table
 *     stakes.
 *
 * `variations.isCustom` and `variations.photoUri` already existed in the schema,
 * so no migration is needed — the columns were there and unused.
 */

import { randomUUID } from 'expo-crypto';
import { db } from './client';
import { variations, movements } from './schema';
import { eq, and } from 'drizzle-orm';
import { fitsOwnedItems } from './equipmentCatalog';
import { inferEquipment } from './program';

export interface LibraryEntry {
  variationId: string;
  name:        string;
  movementId:  string;
  muscle:      string;
  equipment:   string | null;
  isCompound:  boolean;
  isCustom:    boolean;
  /** Can the user actually do this with the equipment they own? */
  available:   boolean;
}

/**
 * The whole library, annotated with whether each entry is doable for this user.
 *
 * Unavailable entries are returned rather than filtered out — knowing that an
 * exercise exists but needs a cable machine is useful information, and hiding it
 * makes the library look thinner than it is.
 */
export async function browseLibrary(owned: Set<string>): Promise<LibraryEntry[]> {
  const rows = await db
    .select({
      variationId: variations.id,
      name:        variations.name,
      movementId:  variations.movementId,
      equipment:   variations.equipment,
      isCustom:    variations.isCustom,
      muscle:      movements.primaryMuscle,
      isCompound:  movements.isCompound,
    })
    .from(variations)
    .innerJoin(movements, eq(variations.movementId, movements.id));

  return rows
    .map(r => ({
      variationId: r.variationId,
      name:        r.name,
      movementId:  r.movementId,
      muscle:      (r.muscle ?? '').toLowerCase(),
      equipment:   r.equipment ?? null,
      isCompound:  !!r.isCompound,
      isCustom:    !!r.isCustom,
      available:   fitsOwnedItems(r.name, r.equipment ?? inferEquipment(r.name), owned),
    }))
    // Available first, then alphabetical — the useful stuff is at the top.
    .sort((a, b) =>
      (a.available === b.available ? 0 : a.available ? -1 : 1) ||
      a.muscle.localeCompare(b.muscle) ||
      a.name.localeCompare(b.name));
}

/**
 * Plain-English names for the movement patterns, with familiar examples.
 *
 * The database stores coaching terms — "Horizontal Push", "Core Anti-Extension".
 * Those are precise and meaningless to most users. Someone adding a belt squat
 * machine should not have to know that it is a "squat pattern"; they should see
 * "Squat — back squat, leg press, hack squat" and recognise it immediately.
 *
 * The examples do the real work: people match their new exercise to something
 * they already know rather than to a category name.
 */
const PATTERN_PLAIN: Record<string, { label: string; examples: string }> = {
  mv_horiz_push:    { label: 'Chest press',          examples: 'Bench press, push-up, chest press machine' },
  mv_incline_push:  { label: 'Incline chest press',  examples: 'Incline bench, incline dumbbell press' },
  mv_horiz_pull:    { label: 'Row',                  examples: 'Barbell row, cable row, dumbbell row' },
  mv_vert_pull:     { label: 'Pull-up / pulldown',   examples: 'Pull-up, chin-up, lat pulldown' },
  mv_vert_push:     { label: 'Overhead press',       examples: 'Shoulder press, military press' },
  mv_chest_fly:     { label: 'Chest fly',            examples: 'Dumbbell fly, cable crossover, pec deck' },
  mv_shrug:         { label: 'Shrug',                examples: 'Barbell shrug, dumbbell shrug' },
  mv_forearm:       { label: 'Wrist / forearm',      examples: 'Wrist curl, reverse wrist curl' },
  mv_lateral_raise: { label: 'Side raise',           examples: 'Lateral raise, cable side raise' },
  mv_rear_delt:     { label: 'Rear delt',            examples: 'Face pull, reverse fly' },
  mv_squat:         { label: 'Squat',                examples: 'Back squat, leg press, goblet squat, hack squat' },
  mv_lunge:         { label: 'Lunge / split squat',  examples: 'Walking lunge, Bulgarian split squat, step-up' },
  mv_leg_ext:       { label: 'Leg extension',        examples: 'Leg extension machine, sissy squat' },
  mv_hip_hinge:     { label: 'Deadlift / hinge',     examples: 'Deadlift, Romanian deadlift, good morning' },
  mv_hip_thrust:    { label: 'Hip thrust',           examples: 'Hip thrust, glute bridge' },
  mv_leg_curl:      { label: 'Leg curl',             examples: 'Lying or seated leg curl, Nordic curl' },
  mv_hip_abd:       { label: 'Hip abduction',        examples: 'Abductor machine, band walk' },
  mv_hip_add:       { label: 'Hip adduction',        examples: 'Adductor machine' },
  mv_calf_raise:    { label: 'Calf raise',           examples: 'Standing or seated calf raise' },
  mv_biceps_curl:   { label: 'Biceps curl',          examples: 'Barbell curl, dumbbell curl, hammer curl' },
  mv_triceps_ext:   { label: 'Triceps extension',    examples: 'Pushdown, skull crusher, dip' },
  mv_core_anti_ext: { label: 'Plank / hold',         examples: 'Plank, ab wheel, dead bug' },
  mv_core_flex:     { label: 'Crunch / sit-up',      examples: 'Crunch, sit-up, hanging leg raise' },
  mv_rotation:      { label: 'Twist',                examples: 'Woodchop, Russian twist' },
  mv_carry:         { label: 'Loaded carry',         examples: "Farmer's walk, suitcase carry" },
};

export interface MovementOption {
  id: string;
  label: string;      // plain-English name
  examples: string;   // familiar exercises that belong here
  muscle: string;
}

export async function getMovementOptions(): Promise<MovementOption[]> {
  const rows = await db
    .select({ id: movements.id, name: movements.name, muscle: movements.primaryMuscle })
    .from(movements);

  return rows
    .map(r => {
      const plain = PATTERN_PLAIN[r.id];
      return {
        id: r.id,
        // Fall back to the database name if a pattern is ever added without a
        // plain-English entry — better an ugly label than a missing option.
        label:    plain?.label    ?? r.name ?? r.id,
        examples: plain?.examples ?? '',
        muscle:   (r.muscle ?? '').toLowerCase(),
      };
    })
    .sort((a, b) => a.muscle.localeCompare(b.muscle) || a.label.localeCompare(b.label));
}

export interface NewCustomExercise {
  name:        string;
  movementId:  string;
  /** barbell | dumbbell | cable | machine | bodyweight */
  equipment:   string;
  isBilateral: boolean;
}

/**
 * Add a user's own exercise.
 *
 * Filed against an existing movement pattern rather than inventing one, so the
 * progression engine, the rep-range logic, and the muscle-volume accounting all
 * keep working without special cases. A custom exercise is a new *variation* of
 * a known pattern, never a new pattern.
 */
export async function addCustomExercise(ex: NewCustomExercise): Promise<string> {
  const name = ex.name.trim();
  if (name.length === 0) throw new Error('An exercise needs a name.');

  // Reuse the movement's rep range defaults so the coach can program it.
  const mv = await db
    .select({ isCompound: movements.isCompound })
    .from(movements)
    .where(eq(movements.id, ex.movementId))
    .limit(1);
  if (mv.length === 0) throw new Error('Unknown movement pattern.');

  const isCompound = !!mv[0].isCompound;
  const id = randomUUID();

  await db.insert(variations).values({
    id,
    movementId:  ex.movementId,
    name,
    isCustom:    true,
    isBilateral: ex.isBilateral,
    repRangeMin: isCompound ? 6  : 10,
    repRangeMax: isCompound ? 10 : 15,
    equipment:   ex.equipment,
    photoUri:    null,
    wgerExerciseId: null,
  });

  return id;
}

export async function getCustomExercises(): Promise<LibraryEntry[]> {
  const rows = await db
    .select({
      variationId: variations.id,
      name:        variations.name,
      movementId:  variations.movementId,
      equipment:   variations.equipment,
      muscle:      movements.primaryMuscle,
      isCompound:  movements.isCompound,
    })
    .from(variations)
    .innerJoin(movements, eq(variations.movementId, movements.id))
    .where(eq(variations.isCustom, true));

  return rows.map(r => ({
    variationId: r.variationId,
    name:        r.name,
    movementId:  r.movementId,
    muscle:      (r.muscle ?? '').toLowerCase(),
    equipment:   r.equipment ?? null,
    isCompound:  !!r.isCompound,
    isCustom:    true,
    available:   true,
  }));
}

/**
 * Delete a custom exercise.
 *
 * Refuses if it has logged history — sets reference the variation, and removing
 * it would orphan real training data. The user can stop programming it instead.
 */
export async function deleteCustomExercise(variationId: string): Promise<{ ok: boolean; reason?: string }> {
  const row = await db
    .select({ isCustom: variations.isCustom })
    .from(variations)
    .where(eq(variations.id, variationId))
    .limit(1);

  if (row.length === 0)  return { ok: false, reason: 'That exercise no longer exists.' };
  if (!row[0].isCustom)  return { ok: false, reason: 'Built-in exercises cannot be deleted.' };

  const { getExerciseHistory } = await import('./exerciseHistory');
  const hist = await getExerciseHistory(variationId);
  if (hist && hist.totalSets > 0) {
    return { ok: false, reason: `You have ${hist.totalSets} logged sets on this — deleting it would erase that history.` };
  }

  await db.delete(variations).where(and(eq(variations.id, variationId), eq(variations.isCustom, true)));
  return { ok: true };
}
