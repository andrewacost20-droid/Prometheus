/**
 * Database client — single shared instance for the app.
 *
 * expo-sqlite opens/creates the file at:
 *   iOS:     <app-sandbox>/Documents/virgo.db
 *   Android: <app-data>/databases/virgo.db
 *
 * Import `db` anywhere you need to query. Do not open additional connections.
 */

import { drizzle } from "drizzle-orm/expo-sqlite";
import { openDatabaseSync } from "expo-sqlite";
import * as schema from "./schema";

const sqlite = openDatabaseSync("virgo.db", { enableChangeListener: true });

export const db = drizzle(sqlite, { schema });
export type DB = typeof db;
