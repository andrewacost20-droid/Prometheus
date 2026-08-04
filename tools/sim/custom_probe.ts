/** Does the coach ever actually pick a user's custom exercise? */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { scoreVariation, generateProgramForProfile, getProgramDays } from './app/db/program';
import { variations, movements, programExercises } from './app/db/schema';
import { addCustomExercise } from './app/db/library';
import { fitsOwnedItems, itemsForProfile } from './app/db/equipmentCatalog';
import { eq } from 'drizzle-orm';

await seedLibrary(db); takeSnapshot();

const prof = (o: any = {}) => ({
  daysPerWeek: 4, splitType: 'coach_decides', goal: 'hypertrophy', experience: 'intermediate',
  equipment: 'commercial_gym', equipmentItems: '', trainingDays: '', sessionMinutes: null,
  injuries: '', baselineSquat: null, baselineBench: null, baselineDeadlift: null,
  barWeight: null, age: null, sex: null, bodyweight: null, units: null,
  lastDeloadAt: null, deloadWeekStart: null, cardioEnabled: false, cardioPlacement: null,
  cardioMinutes: null, cardioLiked: '', cardioDisliked: '', ...o,
});

async function programNames(p: any) {
  const pid = await generateProgramForProfile(p, null);
  const out: string[] = [];
  for (const d of await getProgramDays(pid)) {
    const rows = await db.select({ n: variations.name })
      .from(programExercises)
      .innerJoin(variations, eq(programExercises.variationId, variations.id))
      .where(eq(programExercises.programDayId, d.id));
    out.push(...rows.map(r => r.n));
  }
  return out;
}

// ── Case 1: custom competes with a canonical lift ──
resetDb();
await addCustomExercise({ name: 'Belt Squat Machine', movementId: 'mv_squat', equipment: 'machine', isBilateral: true });
const s1 = scoreVariation('Belt Squat Machine', 'mv_squat', 'commercial_gym', 'intermediate', 'machine');
const s2 = scoreVariation('Barbell Squat',      'mv_squat', 'commercial_gym', 'intermediate', 'barbell');
const s3 = scoreVariation('Leg Press',          'mv_squat', 'commercial_gym', 'intermediate', 'machine');
console.log(`Belt Squat Machine (custom) : ${s1}`);
console.log(`Barbell Squat (canonical)   : ${s2}`);
console.log(`Leg Press (canonical machine): ${s3}`);
const used1 = await programNames(prof());
console.log(`  → programmed? ${used1.includes('Belt Squat Machine') ? 'YES' : 'no'}`);

// ── Case 2: custom fills a genuine GAP (no leg-extension machine owned) ──
resetDb();
const homeItems = 'barbell,dumbbells,flat_bench,squat_rack,pull_up_bar';
const owned = itemsForProfile('home_gym_basic', homeItems);
const legExt = await db.select({ n: variations.name, e: variations.equipment })
  .from(variations).where(eq(variations.movementId, 'mv_leg_ext'));
const fits = legExt.filter(v => fitsOwnedItems(v.n, v.e, owned));
console.log(`\nLeg-extension options for a home-gym user BEFORE adding a custom: ${fits.length} (${fits.map(f=>f.n).join(', ') || 'none'})`);
await addCustomExercise({ name: 'Leg Extension Machine', movementId: 'mv_leg_ext', equipment: 'machine', isBilateral: true });
const s4 = scoreVariation('Leg Extension Machine', 'mv_leg_ext', 'home_gym_basic', 'intermediate', 'machine');
console.log(`Custom "Leg Extension Machine" score for home_gym_basic: ${s4}`);
const used2 = await programNames(prof({ equipment: 'home_gym_basic', equipmentItems: homeItems }));
console.log(`  → programmed? ${used2.includes('Leg Extension Machine') ? 'YES' : 'no'}`);
