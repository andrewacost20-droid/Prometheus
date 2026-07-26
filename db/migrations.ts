/**
 * Runs pending Drizzle migrations then seeds the exercise library on first launch.
 *
 * Call `initDatabase()` once at app startup (before rendering any screens).
 * It is safe to call on every launch — migrations are idempotent and the seed
 * checks for existing rows before inserting.
 */

import { migrate } from "drizzle-orm/expo-sqlite/migrator";
import { db } from "./client";
import { seedLibrary } from "./seed/seeder";
import migrations from "./migrations/migrations";

export async function initDatabase(): Promise<void> {
  await migrate(db, migrations);
  await seedLibrary(db);
}
