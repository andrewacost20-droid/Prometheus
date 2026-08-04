import { db } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { variations, movements } from './app/db/schema';
import { eq } from 'drizzle-orm';
await seedLibrary(db);
const rows = await db.select({
  n: variations.name, mv: variations.movementId, mvn: movements.name,
  eq: variations.equipment, bi: variations.isBilateral,
  pm: movements.primaryMuscle, c: movements.isCompound,
}).from(variations).innerJoin(movements, eq(variations.movementId, movements.id));
const g = new Map<string, any[]>();
for (const r of rows as any[]) (g.get(r.mvn) ?? g.set(r.mvn, []).get(r.mvn)!).push(r);
const only = process.env.MV;
if (!only) {
  console.log('movement                 n   primary      compound');
  for (const [k,v] of [...g].sort((a,b)=>b[1].length-a[1].length))
    console.log(`${k.padEnd(24)} ${String(v.length).padStart(3)}   ${v[0].pm.padEnd(11)}  ${v[0].c?'YES':'no'}`);
  console.log('\nTOTAL', rows.length);
} else {
  for (const k of only.split('|')) {
    const v = (g.get(k) ?? []).sort((a,b)=>a.n.localeCompare(b.n));
    console.log(`\n=== ${k}  (${v.length})  primary=${v[0]?.pm} compound=${v[0]?.c?'Y':'n'} ===`);
    for (const r of v) console.log(`  ${r.eq.padEnd(10)} ${r.bi?'  ':'UNI'} ${r.n}`);
  }
}
