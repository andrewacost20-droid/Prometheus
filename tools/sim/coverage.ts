/** Does every equipment situation get a complete, trainable program? */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { generateProgramForProfile, getProgramDays } from './app/db/program';
import { programExercises, variations, movements } from './app/db/schema';
import { eq } from 'drizzle-orm';

const SETUPS: Array<[string, string, string]> = [
  ['Commercial gym',        'commercial_gym', ''],
  ['Home: barbell + rack',  'home_gym_basic', ''],
  ['Home: dumbbells only',  'home_gym_basic', 'dumbbells,adjustable_bench'],
  ['Home: dumbbells, no bench', 'home_gym_basic', 'dumbbells'],
  ['Bodyweight only',       'bodyweight',     ''],
  ['Bodyweight + bands',    'bodyweight',     'pull_up_bar,resistance_bands'],
  ['Bands only, no bar',    'bodyweight',     'resistance_bands'],
  ['Hotel: bands + nothing','bodyweight',     'resistance_bands,adjustable_bench'],
  ['Garage: barbell only',  'home_gym_basic', 'barbell,squat_rack'],
  ['Machines only gym',     'commercial_gym', 'leg_press,chest_press_machine,lat_pulldown,seated_row_machine,leg_curl_machine,leg_extension_machine,calf_machine,pec_deck,shoulder_press_machine,cable_machine,preacher_curl_machine,hip_abduction_machine,smith_machine,hack_squat'],
];

await seedLibrary(db); takeSnapshot();
const report: any[] = [];

// Every split the user can pick, not just 'coach_decides'. Explicitly choosing
// PPL on bodyweight produced a 1-exercise pull day — invisible here until the
// split was varied.
const SPLITS = ['coach_decides', 'upper_lower', 'push_pull_legs', 'full_body'];

for (const [name, equipment, items] of SETUPS) {
  for (const days of [2, 4, 6]) {
   for (const splitType of SPLITS) {
    resetDb();
    const profile: any = {
      daysPerWeek: days, splitType, goal: 'hypertrophy',
      experience: 'intermediate', equipment, equipmentItems: items,
      trainingDays: '', sessionMinutes: null, injuries: '',
      baselineSquat: null, baselineBench: null, baselineDeadlift: null,
      barWeight: null, age: null, sex: null, bodyweight: null, units: null,
      lastDeloadAt: null, deloadWeekStart: null,
    };
    const pid = await generateProgramForProfile(profile, null);
    const dayList = await getProgramDays(pid);
    let total = 0; const muscles = new Set<string>(); let emptyDays = 0;
    for (const d of dayList) {
      const rows = await db.select({ m: movements.primaryMuscle })
        .from(programExercises)
        .innerJoin(variations, eq(programExercises.variationId, variations.id))
        .innerJoin(movements, eq(variations.movementId, movements.id))
        .where(eq(programExercises.programDayId, d.id));
      if (rows.length < 2) emptyDays++;   // a 1-exercise day is a failure too
      total += rows.length;
      rows.forEach(r => muscles.add(r.m));
    }
    report.push({ setup: name, split: splitType, days, exercises: total, emptyDays, muscles: [...muscles].sort().join(',') });
   }
  }
}
console.table(report);

const bad = report.filter(r => r.emptyDays > 0);
console.log(`\n${report.length} combinations (setup x split x days) checked.`);
if (bad.length === 0) {
  console.log('PASS — every day in every combination has at least 2 exercises.');
} else {
  console.log(`FAIL — ${bad.length} combination(s) with a thin or empty day:`);
  for (const b of bad) console.log(`   ${b.setup} / ${b.split} / ${b.days}d → ${b.emptyDays} bad day(s)`);
}
process.exit(bad.length > 0 ? 1 : 0);
