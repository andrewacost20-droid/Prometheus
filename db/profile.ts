import { db } from './client';
import { userProfile } from './schema';
import { eq } from 'drizzle-orm';

export interface UserProfile {
  daysPerWeek:     number;
  splitType:       string;
  goal:            string;
  experience:      string;
  equipment:       string;        // preset bucket (commercial_gym | home_gym_basic | bodyweight)
  trainingDays:    string;        // comma-separated day indices "1,3,5" (0=Sun…6=Sat)
  activeProgramId: string | null;
  // --- Intake v2 ---
  equipmentItems:  string;        // comma-separated item ids ('' = derive from equipment preset)
  injuries:        string;        // comma-separated body areas ('' = none)
  sessionMinutes:  number | null; // time budget per session
  baselineSquat:   number | null; // rough working weights (lbs), null = unknown
  baselineBench:   number | null;
  baselineDeadlift: number | null;
  barWeight:       number | null; // barbell weight for plate math (null = 45-lb Olympic bar)
  age:             number | null; // optional — 55+ gets longer rests
  sex:             string | null; // optional: male | female | null
  bodyweight:      number | null; // optional, lbs
}

const PROFILE_ID = 1;

/** Returns the saved profile, or null if onboarding hasn't been completed. */
export async function getProfile(): Promise<UserProfile | null> {
  const rows = await db.select().from(userProfile).where(eq(userProfile.id, PROFILE_ID));
  const row = rows[0];
  if (
    !row ||
    row.daysPerWeek == null ||
    !row.splitType ||
    !row.goal ||
    !row.experience ||
    !row.equipment
  ) return null;

  return {
    daysPerWeek:     row.daysPerWeek,
    splitType:       row.splitType,
    goal:            row.goal,
    experience:      row.experience,
    equipment:       row.equipment,
    trainingDays:    row.trainingDays ?? '',
    activeProgramId: row.activeProgramId ?? null,
    equipmentItems:  row.equipmentItems ?? '',
    injuries:        row.injuries ?? '',
    sessionMinutes:  row.sessionMinutes ?? null,
    baselineSquat:   row.baselineSquat ?? null,
    baselineBench:   row.baselineBench ?? null,
    baselineDeadlift: row.baselineDeadlift ?? null,
    barWeight:       row.barWeight ?? null,
    age:             row.age ?? null,
    sex:             row.sex ?? null,
    bodyweight:      row.bodyweight ?? null,
  };
}

/** Upsert the onboarding answers (id = 1). Does NOT touch activeProgramId. */
export async function saveProfile(profile: Omit<UserProfile, 'activeProgramId'>): Promise<void> {
  const now = new Date();
  const existing = await db.select({ id: userProfile.id }).from(userProfile).where(eq(userProfile.id, PROFILE_ID));

  const fields = {
    daysPerWeek:     profile.daysPerWeek,
    splitType:       profile.splitType,
    goal:            profile.goal,
    experience:      profile.experience,
    equipment:       profile.equipment,
    trainingDays:    profile.trainingDays,
    equipmentItems:  profile.equipmentItems,
    injuries:        profile.injuries,
    sessionMinutes:  profile.sessionMinutes,
    baselineSquat:   profile.baselineSquat,
    baselineBench:   profile.baselineBench,
    baselineDeadlift: profile.baselineDeadlift,
    barWeight:       profile.barWeight ?? null,
    age:             profile.age ?? null,
    sex:             profile.sex ?? null,
    bodyweight:      profile.bodyweight ?? null,
  };

  if (existing.length > 0) {
    await db
      .update(userProfile)
      .set({ ...fields, updatedAt: now })
      .where(eq(userProfile.id, PROFILE_ID));
  } else {
    await db.insert(userProfile).values({
      id: PROFILE_ID,
      ...fields,
      createdAt: now,
      updatedAt: now,
    });
  }
}

/** Persist the user's bar weight choice (tap-to-cycle in the workout screen). */
export async function saveBarWeight(barWeight: number): Promise<void> {
  await db
    .update(userProfile)
    .set({ barWeight, updatedAt: new Date() })
    .where(eq(userProfile.id, PROFILE_ID));
}

/** Write the active program id after generation. */
export async function saveActiveProgramId(programId: string): Promise<void> {
  await db
    .update(userProfile)
    .set({ activeProgramId: programId, updatedAt: new Date() })
    .where(eq(userProfile.id, PROFILE_ID));
}
