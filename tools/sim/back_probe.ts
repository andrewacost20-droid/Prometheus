/** With literally no equipment, can the user train their back at all? */
import { db } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { variations, movements } from './app/db/schema';
import { fitsOwnedItems } from './app/db/equipmentCatalog';
import { eq, inArray } from 'drizzle-orm';

await seedLibrary(db);
const rows = await db.select({ name: variations.name, eq_: variations.equipment, mv: variations.movementId })
  .from(variations).innerJoin(movements, eq(variations.movementId, movements.id))
  .where(inArray(variations.movementId, ['mv_horiz_pull', 'mv_vert_pull']));

const owned = new Set(['outdoor']);
const fits = rows.filter(r => fitsOwnedItems(r.name!, r.eq_, owned));
console.log(`Back movements in library: ${rows.length}`);
console.log(`Doable with NO equipment (outdoor only): ${fits.length}`);
for (const f of fits.slice(0, 12)) console.log(`   ${f.name}  [${f.eq_ ?? 'bodyweight'}]  ${f.mv}`);

console.log('\nBodyweight-tagged back movements that were REJECTED:');
const rejected = rows.filter(r => (r.eq_ === 'body only' || r.eq_ === 'bodyweight' || !r.eq_) && !fitsOwnedItems(r.name!, r.eq_, owned));
for (const r of rejected.slice(0, 15)) console.log(`   ${r.name}  [${r.eq_ ?? 'null'}]`);
