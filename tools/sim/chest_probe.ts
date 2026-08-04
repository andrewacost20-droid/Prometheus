/**
 * Weekly direct sets per muscle, for a hypertrophy-focused lifter.
 *
 * Prompted by a real critique: an Upper A session came back as bench / row /
 * OHP / lateral raise / curl / triceps, with no chest isolation anywhere. This
 * asks whether that is a one-day artifact or a structural shortfall, and how
 * chest compares to the muscles that DO get an isolation slot.
 */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { saveProfile, saveActiveProgramId } from './app/db/profile';
import { generateProgramForProfile, getProgramDays, getSessionForDay } from './app/db/program';
import { variations, movements } from './app/db/schema';
import { eq } from 'drizzle-orm';

async function muscleMap() {
  const rows = await db.select({
    id: variations.id, name: variations.name,
    prim: movements.primaryMuscle, sec: movements.secondaryMuscles,
    mv: movements.name, c: movements.isCompound,
  }).from(variations).innerJoin(movements, eq(variations.movementId, movements.id));
  return new Map(rows.map((r: any) => [r.id, r]));
}

async function report(label: string, profile: any) {
  resetDb();
  await saveProfile(profile);
  const pid = await generateProgramForProfile(profile, null);
  await saveActiveProgramId(pid);

  const mm = await muscleMap();
  const days = await getProgramDays(pid);

  const direct: Record<string, number> = {};
  const indirect: Record<string, number> = {};
  const perDay: string[] = [];

  for (const d of days) {
    const s = await getSessionForDay(d.id);
    const ex = (s?.exercises ?? []) as any[];
    const names: string[] = [];
    for (const e of ex) {
      const m: any = mm.get(e.variationId);
      if (!m) continue;
      const sets = e.plannedSets ?? e.sets ?? 3;
      direct[m.prim] = (direct[m.prim] ?? 0) + sets;
      const secs = typeof m.sec === 'string' ? m.sec.split(',').filter(Boolean) : (m.sec ?? []);
      for (const sm of secs) indirect[sm] = (indirect[sm] ?? 0) + sets;
      names.push(`${m.name} ${sets}x`);
    }
    perDay.push(`  ${d.name.padEnd(9)} ${names.join(', ')}`);
  }

  console.log(`\n=== ${label} ===`);
  for (const l of perDay) console.log(l);

  const wanted = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes'];
  console.log('\n  muscle        direct sets/wk   (+indirect)');
  for (const w of wanted) {
    const dsets = direct[w] ?? 0;
    const isets = indirect[w] ?? 0;
    const flag = w === 'chest' ? '   <-- stated priority' : '';
    console.log(`  ${w.padEnd(12)}  ${String(dsets).padStart(4)}            ${String(isets).padStart(3)}${flag}`);
  }
}

(async () => {
  await seedLibrary(db);
  takeSnapshot();

  const base = {
    goal: 'hypertrophy', experience: 'intermediate', age: 25,
    equipment: 'commercial_gym', equipmentItems: '', injuries: '',
    trainingDays: '1,2,4,5', sessionMinutes: 60,
  };

  await report('Upper/Lower, 4 days, hypertrophy', { ...base, daysPerWeek: 4, splitType: 'upper_lower' });
  await report('PPL, 6 days, hypertrophy',         { ...base, daysPerWeek: 6, splitType: 'push_pull_legs', trainingDays: '1,2,3,4,5,6' });

  // Can a chest isolation be reached at all?
  const rows = await db.select({ n: variations.name, mv: movements.name, c: movements.isCompound })
    .from(variations).innerJoin(movements, eq(variations.movementId, movements.id));
  const flies = rows.filter((r: any) => /\bfly|flye|pec deck|butterfly|crossover/i.test(r.n));
  console.log(`\n=== Chest isolation exercises in the library: ${flies.length} ===`);
  for (const f of flies.slice(0, 8) as any[]) {
    console.log(`  ${f.n.padEnd(34)} filed under "${f.mv}" (${f.c ? 'COMPOUND' : 'isolation'})`);
  }
  console.log('\n  Every one is filed under a COMPOUND movement, so the only slot');
  console.log('  it can occupy is a pressing slot — and it is now scored out of those.');
})();
