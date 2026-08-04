/**
 * SEED UPGRADE TEST
 *
 * Fresh installs get the new exercise classification for free, because the
 * importer runs on first launch. Everyone already using the app does not: their
 * variation rows were written once and are never re-imported.
 *
 * That makes the upgrade path the risky one, and it is invisible to every other
 * test in this directory, all of which start from a fresh database. This test
 * builds the OLD state on purpose, runs the seeder the way a real app launch
 * would, and checks that the library actually converged.
 *
 * Run: npx tsx seed_upgrade_test.ts
 */
import { db, resetDb } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { variations, movements } from './app/db/schema';
import { eq, and } from 'drizzle-orm';
import { sql } from 'drizzle-orm';

let pass = 0, failed = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${detail}`); }
}

const FLY = 'mv_chest_fly';
const CUSTOM_ID = 'v_user_custom_fly';

async function flyCount() {
  const r = await db.select({ id: variations.id }).from(variations).where(eq(variations.movementId, FLY));
  return r.length;
}
async function movementExists() {
  const r = await db.select({ id: movements.id }).from(movements).where(eq(movements.id, FLY));
  return r.length > 0;
}

(async () => {
  // ── 1. Fresh install: the new classification applies immediately ──────────
  resetDb();
  await seedLibrary(db);

  const freshFlies = await flyCount();
  check('fresh install creates the Chest Fly movement', await movementExists());
  check('fresh install files flyes under it', freshFlies > 8, `got ${freshFlies}`);

  // ── 2. Rewind to what an existing user's database actually looks like ─────
  // Flyes back on Horizontal Push, and the Chest Fly movement absent entirely,
  // exactly as it would be for anyone who installed before this change.
  await db.update(variations).set({ movementId: 'mv_horiz_push' }).where(eq(variations.movementId, FLY));
  await db.delete(movements).where(eq(movements.id, FLY));

  // A user-created exercise that would be caught by a careless name-based
  // remap. It must survive untouched.
  await db.insert(variations).values({
    id: CUSTOM_ID, movementId: 'mv_horiz_push', name: 'My Cable Fly',
    isCustom: true, isBilateral: true, repRangeMin: 10, repRangeMax: 15,
    equipment: 'cable',
  } as any);

  check('rewind removed the movement', !(await movementExists()));
  check('rewind emptied the movement', (await flyCount()) === 0);

  // ── 3. Launch the app again — this is the upgrade ─────────────────────────
  await seedLibrary(db);

  const afterFlies = await flyCount();
  check('upgrade re-creates the Chest Fly movement', await movementExists());
  check('upgrade remaps the flyes onto it', afterFlies === freshFlies,
        `expected ${freshFlies}, got ${afterFlies}`);

  const custom = await db.select({ mv: variations.movementId, c: variations.isCustom })
    .from(variations).where(eq(variations.id, CUSTOM_ID));
  check('upgrade leaves the user\'s custom exercise alone',
        custom[0]?.mv === 'mv_horiz_push', `moved to ${custom[0]?.mv}`);

  // ── 4. Idempotent: launching again changes nothing and re-runs no updates ─
  await seedLibrary(db);
  await seedLibrary(db);
  check('repeated launches are stable', (await flyCount()) === freshFlies);

  const total = await db.select({ n: sql<number>`count(*)` }).from(variations);
  check('no duplicate rows introduced', Number(total[0].n) > 500 && Number(total[0].n) < 700,
        `${total[0].n} variations`);

  console.log(`\n${pass} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
