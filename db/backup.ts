/**
 * Full backup and restore — everything the user created, in one JSON file.
 *
 * The user saves it wherever they want (iCloud Drive, Files, email). It goes
 * to THEIR storage, not our servers, so the privacy story is unchanged.
 *
 * The exercise library isn't included — it ships with the app and reseeds on
 * install. Custom exercises the user added ARE included, because sessions
 * reference them.
 */

import { db } from './client';
import {
  userProfile, programs, programDays, programExercises,
  sessions, exercisesInSession, sets, variations,
} from './schema';
import { eq } from 'drizzle-orm';

export const BACKUP_VERSION = 1;

export interface BackupFile {
  app: 'prometheus';
  version: number;
  createdAt: string;
  counts: { sessions: number; sets: number };
  data: Record<string, any[]>;
}

const asMs = (v: any) => (v instanceof Date ? v.getTime() : v ?? null);
const asDate = (v: any) => (v == null ? null : new Date(Number(v)));

/** Serialize all user-created data. */
export async function buildBackup(): Promise<BackupFile> {
  const [profileRows, programRows, dayRows, progExRows, sessionRows, eisRows, setRows, customVars] =
    await Promise.all([
      db.select().from(userProfile),
      db.select().from(programs),
      db.select().from(programDays),
      db.select().from(programExercises),
      db.select().from(sessions),
      db.select().from(exercisesInSession),
      db.select().from(sets),
      db.select().from(variations).where(eq(variations.isCustom, true)),
    ]);

  return {
    app: 'prometheus',
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    counts: { sessions: sessionRows.length, sets: setRows.length },
    data: {
      userProfile: profileRows.map(r => ({ ...r, createdAt: asMs(r.createdAt), updatedAt: asMs(r.updatedAt) })),
      variations: customVars,
      programs: programRows.map(r => ({ ...r, createdAt: asMs(r.createdAt), endedAt: asMs(r.endedAt) })),
      programDays: dayRows,
      programExercises: progExRows,
      sessions: sessionRows.map(r => ({ ...r, startedAt: asMs(r.startedAt), completedAt: asMs(r.completedAt) })),
      exercisesInSession: eisRows,
      sets: setRows,
    },
  };
}

export function validateBackup(raw: any): { ok: true; file: BackupFile } | { ok: false; reason: string } {
  if (!raw || raw.app !== 'prometheus') return { ok: false, reason: "That file isn't a Prometheus backup." };
  if (typeof raw.version !== 'number' || raw.version > BACKUP_VERSION) {
    return { ok: false, reason: 'That backup was made by a newer version of the app. Update Prometheus and try again.' };
  }
  if (!raw.data?.sessions) return { ok: false, reason: 'That backup file looks incomplete.' };
  return { ok: true, file: raw as BackupFile };
}

/**
 * Replace all user data with the backup's contents.
 * Destructive by design — the caller must confirm first.
 */
export async function restoreBackup(file: BackupFile): Promise<void> {
  const d = file.data;

  // Clear current user data (cascades handle children)
  await db.delete(sessions);
  await db.delete(programs);
  await db.delete(variations).where(eq(variations.isCustom, true));
  await db.delete(userProfile);

  const chunk = <T,>(arr: T[], n = 50) =>
    Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

  // Insert in dependency order
  for (const c of chunk(d.variations ?? [])) if (c.length) await db.insert(variations).values(c).onConflictDoNothing();

  for (const c of chunk(d.programs ?? [])) if (c.length) {
    await db.insert(programs).values(c.map((r: any) => ({ ...r, createdAt: asDate(r.createdAt)!, endedAt: asDate(r.endedAt) })));
  }
  for (const c of chunk(d.programDays ?? []))       if (c.length) await db.insert(programDays).values(c);
  for (const c of chunk(d.programExercises ?? []))  if (c.length) await db.insert(programExercises).values(c);

  for (const c of chunk(d.sessions ?? [])) if (c.length) {
    await db.insert(sessions).values(c.map((r: any) => ({ ...r, startedAt: asDate(r.startedAt)!, completedAt: asDate(r.completedAt) })));
  }
  for (const c of chunk(d.exercisesInSession ?? [])) if (c.length) await db.insert(exercisesInSession).values(c);
  for (const c of chunk(d.sets ?? []))                if (c.length) await db.insert(sets).values(c);

  for (const r of d.userProfile ?? []) {
    await db.insert(userProfile).values({ ...r, createdAt: asDate(r.createdAt), updatedAt: asDate(r.updatedAt) });
  }
}
