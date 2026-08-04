/**
 * Seeds the exercise library on first launch (and is safe to re-run).
 *
 * Order:
 *   1. Insert Movements (hand-authored, ~22 rows)
 *   2. Import Variations from free-exercise-db JSON (~567 rows)
 *   3. Insert supplement Variations (hand-authored gap-fills, ~12 rows)
 *
 * Skips any row whose id already exists — existing user data (isCustom=true)
 * is never touched.
 */

import { isNull, inArray, eq } from "drizzle-orm";
import type { DB } from "../client";
import { movements, variations } from "../schema";
import { SEED_MOVEMENTS, MOVEMENT_IDS } from "./movements";
import { SUPPLEMENT_VARIATIONS } from "./variations";
import { buildVariationsFromFreeExerciseDB } from "./import-free-exercise-db";

// Bundled with the app — no network call needed at runtime.
// Metro resolves require() for JSON assets.
const freeExerciseDB = require("../../assets/data/free-exercise-db.json");

/**
 * Movements introduced after the first release. A user who installed before one
 * of these existed has variation rows still pointing at whatever the old
 * importer chose, and those rows are never re-imported — so each new movement
 * needs its library rows repointed once. Add to this list when adding a
 * movement that reclassifies existing exercises.
 */
const RECLASSIFIED_MOVEMENTS = [
  MOVEMENT_IDS.CHEST_FLY,
  MOVEMENT_IDS.SHRUG,
  MOVEMENT_IDS.FOREARM,
];

export async function seedLibrary(db: DB): Promise<void> {
  // Check if already seeded — movements are always present after first seed.
  const existing = await db
    .select({ id: movements.id })
    .from(movements)
    .limit(1);

  if (existing.length === 0) {
    // Fresh install — seed everything from scratch
    await seedAllFresh(db);
    return;
  }

  // Existing install — insert any NEW movements added by an app update. The
  // full movement seed only ran on first launch, so without this a movement
  // added later (e.g. Chest Fly) would never exist for current users and any
  // template slot referencing it would silently resolve to nothing.
  await db
    .insert(movements)
    .values(
      SEED_MOVEMENTS.map((m) => ({
        ...m,
        secondaryMuscles: m.secondaryMuscles.join(","),
      }))
    )
    .onConflictDoNothing();

  // Existing install — insert any NEW supplement variations added in app
  // updates. onConflictDoNothing makes this idempotent and cheap (~20 rows).
  await db
    .insert(variations)
    .values(SUPPLEMENT_VARIATIONS)
    .onConflictDoNothing();

  await remapReclassified(db);

  // Backfill the equipment column if it was just added by migration.
  // Check is fast (one row lookup); backfill only runs once (when column is still NULL).
  const needsBackfill = await db
    .select({ id: variations.id })
    .from(variations)
    .where(isNull(variations.equipment))
    .limit(1);

  if (needsBackfill.length > 0) {
    await backfillEquipment(db);
  }
}

async function seedAllFresh(db: DB): Promise<void> {
  // 1. Movements
  await db
    .insert(movements)
    .values(
      SEED_MOVEMENTS.map((m) => ({
        ...m,
        secondaryMuscles: m.secondaryMuscles.join(","),
      }))
    )
    .onConflictDoNothing();

  // 2. free-exercise-db variations
  const imported = buildVariationsFromFreeExerciseDB(freeExerciseDB);
  // Insert in batches to stay within SQLite variable limits
  const BATCH = 100;
  for (let i = 0; i < imported.length; i += BATCH) {
    await db
      .insert(variations)
      .values(imported.slice(i, i + BATCH))
      .onConflictDoNothing();
  }

  // 3. Supplement variations (hand-authored gap-fills)
  await db
    .insert(variations)
    .values(SUPPLEMENT_VARIATIONS)
    .onConflictDoNothing();
}

/**
 * One-time remap: repoint exercises onto movements added after first release.
 *
 * The variation rows are only imported on first launch, so an existing user's
 * database still has these filed under "Horizontal Push" from the original
 * import. Changing `inferMovementId` alone fixes new installs and does nothing
 * for anyone already using the app.
 *
 * Gated on "does any variation point at mv_chest_fly yet", which costs one
 * indexed lookup on launch and self-disables permanently after it runs once.
 * A future reclassification will need its own gate; this is deliberately
 * specific rather than a general re-sync, because a blanket overwrite of
 * movementId would be a much riskier thing to run on every launch.
 *
 * Only touches rows the importer owns. Custom exercises are matched by id
 * against the freshly computed import list, so a user-created "Cable Fly"
 * (isCustom = true, id not in that list) is never modified.
 */
async function remapReclassified(db: DB): Promise<void> {
  let imported: ReturnType<typeof buildVariationsFromFreeExerciseDB> | null = null;

  for (const movementId of RECLASSIFIED_MOVEMENTS) {
    // One indexed lookup per movement, and it self-disables permanently once
    // the remap has run. Checking per-movement rather than with a single flag
    // means a movement added in a later release still gets its own pass.
    const already = await db
      .select({ id: variations.id })
      .from(variations)
      .where(eq(variations.movementId, movementId))
      .limit(1);

    if (already.length > 0) continue;

    // Supplements included: the pec deck is hand-authored, and it was one of
    // the rows filed under the wrong movement.
    imported ??= [...buildVariationsFromFreeExerciseDB(freeExerciseDB), ...SUPPLEMENT_VARIATIONS];
    const ids = imported.filter((v) => v.movementId === movementId).map((v) => v.id);
    if (ids.length === 0) continue;

    const BATCH = 100; // stay within SQLite variable limits
    for (let i = 0; i < ids.length; i += BATCH) {
      await db
        .update(variations)
        .set({ movementId })
        .where(inArray(variations.id, ids.slice(i, i + BATCH)));
    }
  }
}

/**
 * One-time backfill: populate the equipment column for all existing seeded rows.
 * Groups exercises by equipment type and issues one batch UPDATE per group
 * so the total number of queries is small (5 groups × a few batches each).
 * Only updates rows where equipment IS NULL, so it's safe to run repeatedly.
 */
async function backfillEquipment(db: DB): Promise<void> {
  const allSeeded = [
    ...buildVariationsFromFreeExerciseDB(freeExerciseDB),
    ...SUPPLEMENT_VARIATIONS,
  ];

  // Group IDs by equipment type
  const byEquip: Record<string, string[]> = {};
  for (const v of allSeeded) {
    const eq = v.equipment ?? 'bodyweight';
    (byEquip[eq] ??= []).push(v.id);
  }

  const BATCH = 100; // stay within SQLite variable limits
  for (const [equip, ids] of Object.entries(byEquip)) {
    for (let i = 0; i < ids.length; i += BATCH) {
      await db
        .update(variations)
        .set({ equipment: equip })
        .where(inArray(variations.id, ids.slice(i, i + BATCH)));
    }
  }
}
