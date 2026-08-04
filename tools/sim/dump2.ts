import { db } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { variations, movements } from './app/db/schema';
import { eq } from 'drizzle-orm';
await seedLibrary(db);
const rows = await db.select({ n: variations.name, mvn: movements.name })
  .from(variations).innerJoin(movements, eq(variations.movementId, movements.id));
const g = new Map<string, string[]>();
for (const r of rows as any[]) (g.get(r.mvn) ?? g.set(r.mvn, []).get(r.mvn)!).push(r.n);
for (const k of (process.env.MV||'').split('|')) {
  const v = (g.get(k)??[]).sort();
  console.log(`\n=== ${k} (${v.length}) ===\n${v.join(' · ')}`);
}
