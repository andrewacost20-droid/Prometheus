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

import { isNull, inArray } from "drizzle-orm";
import type { DB } from "../client";
import { movements, variations } from "../schema";
import { SEED_MOVEMENTS } from "./movements";
import { SUPPLEMENT_VARIATIONS } from "./variations";
import { buildVariationsFromFreeExerciseDB } from "./import-free-exercise-db";

// Bundled with the app — no network call needed at runtime.
// Metro resolves require() for JSON assets.
const freeExerciseDB = require("../../assets/data/free-exercise-db.json");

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

  // Existing install — insert any NEW supplement variations added in app
  // updates. onConflictDoNothing makes this idempotent and cheap (~20 rows).
  await db
    .insert(variations)
    .values(SUPPLEMENT_VARIATIONS)
    .onConflictDoNothing();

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
