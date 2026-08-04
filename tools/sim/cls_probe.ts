import { db } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { variations, movements } from './app/db/schema';
import { eq } from 'drizzle-orm';
await seedLibrary(db);
const rows = await db.select({ n: variations.name, m: movements.name, c: movements.isCompound })
  .from(variations).innerJoin(movements, eq(variations.movementId, movements.id));
// Names that are almost certainly isolation work regardless of what movement they landed on
const ISO_WORDS = /curl|raise|extension|fly|flye|adduction|abduction|kickback|shrug|crunch|pushdown|pullover|rotation|face pull|calf/i;
const bad = rows.filter((r:any) => r.c && ISO_WORDS.test(r.n));
console.log(`${rows.length} variations, ${bad.length} classified COMPOUND but named like isolation:\n`);
const byMv = new Map<string,string[]>();
for (const b of bad as any[]) { const a = byMv.get(b.m) ?? []; a.push(b.n); byMv.set(b.m, a); }
for (const [m, ns] of byMv) console.log(`  ${m.padEnd(18)} ${ns.slice(0,6).join(', ')}${ns.length>6?` (+${ns.length-6})`:''}`);
