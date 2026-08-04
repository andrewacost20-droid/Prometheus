/** The exact profile from the screenshots: home gym, 45 min, 5 days, beginner, strength */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { generateProgramForProfile, getProgramDays } from './app/db/program';
import { programExercises, variations } from './app/db/schema';
import { eq } from 'drizzle-orm';

await seedLibrary(db); takeSnapshot(); resetDb();

const profile: any = {
  daysPerWeek: 5, splitType: 'coach_decides', goal: 'strength',
  experience: 'beginner', equipment: 'home_gym_basic',
  equipmentItems: 'barbell,dumbbells,flat_bench,pull_up_bar,outdoor',
  trainingDays: '', sessionMinutes: 45, injuries: '',
  baselineSquat: null, baselineBench: null, baselineDeadlift: null,
  barWeight: null, age: null, sex: null, bodyweight: null, units: null,
  lastDeloadAt: null, deloadWeekStart: null,
  cardioEnabled: true, cardioPlacement: 'finisher', cardioMinutes: null,
  cardioLiked: '', cardioDisliked: '',
};

const pid = await generateProgramForProfile(profile, null);
for (const d of await getProgramDays(pid)) {
  const rows = await db.select({
      name: variations.name, sets: programExercises.plannedSets,
      rMin: programExercises.repRangeMin, rMax: programExercises.repRangeMax,
      rest: programExercises.restSeconds,
    }).from(programExercises)
    .innerJoin(variations, eq(programExercises.variationId, variations.id))
    .where(eq(programExercises.programDayId, d.id))
    .orderBy(programExercises.orderIndex);
  const sec = rows.reduce((s, r) => s + 45 + (r.sets ?? 0) * (40 + (r.rest ?? 0)), 0);
  console.log(`\n${d.name}  —  est ${Math.round(sec / 60)} min of lifting (budget 45)`);
  for (const r of rows) {
    console.log(`   ${String(r.sets).padStart(2)} x ${r.rMin}-${r.rMax}  rest ${String(r.rest).padStart(3)}s   ${r.name}`);
  }
}
