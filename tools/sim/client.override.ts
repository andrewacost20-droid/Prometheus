// SIMULATION client — sql.js (WASM SQLite) instead of expo-sqlite.
// Everything else in db/ is the app's real code, unmodified.
import initSqlJs from 'sql.js';
import { drizzle } from 'drizzle-orm/sql-js';
import migrations from './migrations/migrations';

const SQL = await initSqlJs();
let sqlite = new SQL.Database();
export let db: any = drizzle(sqlite);
export type DB = typeof db;

function runMigrations(s: any) {
  for (const key of Object.keys(migrations.migrations)) {
    for (const stmt of (migrations.migrations as any)[key].split('--> statement-breakpoint')) {
      const sql = stmt.trim();
      if (sql) s.run(sql);
    }
  }
}
runMigrations(sqlite);

let snapshot: Uint8Array | null = null;
/** Call AFTER seeding the library once: snapshots the DB for fast per-user clones. */
export function takeSnapshot() { snapshot = sqlite.export(); }
/** Fresh user: restore library-only snapshot (or empty migrated DB). */
export function resetDb() {
  sqlite.close();
  sqlite = snapshot ? new SQL.Database(snapshot) : new SQL.Database();
  if (!snapshot) runMigrations(sqlite);
  db = drizzle(sqlite);
}
