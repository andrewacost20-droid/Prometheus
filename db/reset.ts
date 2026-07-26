/**
 * Full user-data reset — wipes profile, programs, and all workout history.
 * The exercise library (movements/variations) stays seeded.
 *
 * Deletion order respects FKs; sessions/programs cascade to their children.
 * Used by the "Start fresh" option on the coach button (demo/dev reset).
 */

import { db } from './client';
import { sessions, programs, userProfile, variations } from './schema';
import { eq } from 'drizzle-orm';

export async function resetAllUserData(): Promise<void> {
  await db.delete(sessions);      // cascades exercises_in_session + sets
  await db.delete(programs);      // cascades program_days + program_exercises
  await db.delete(variations).where(eq(variations.isCustom, true));
  await db.delete(userProfile);
}
