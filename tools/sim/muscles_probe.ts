import { db } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { movements } from './app/db/schema';
await seedLibrary(db);
const rows = await db.select({ id: movements.id, m: movements.primaryMuscle, c: movements.isCompound }).from(movements);
console.log('distinct primaryMuscle values:');
console.log([...new Set(rows.map(r => r.m))].sort().join(', '));
console.log('\nmovement → muscle:');
for (const r of rows) console.log(`  ${r.id?.padEnd(20)} ${r.m}${r.c ? '  (compound)' : ''}`);
