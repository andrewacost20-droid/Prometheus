/**
 * RUNTIME EXERCISE ORDER AUDIT
 *
 * order_audit.ts proves the TEMPLATES are ordered correctly. That is the plan.
 * This checks what the generator actually BUILDS, which is a different thing:
 * equipment limits, injuries and time budgets all force substitutions, and a
 * substitution can quietly turn a compound slot into an isolation exercise. If
 * slot 1 falls back to a leg extension while slot 2 stays a squat, the session
 * is isolation-first and no template check would catch it.
 *
 * Rule enforced: within a session, no compound may appear after an isolation.
 *
 * Run: npx tsx runtime_order_audit.ts
 */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { saveProfile, saveActiveProgramId } from './app/db/profile';
import { generateProgramForProfile, getProgramDays, getSessionForDay } from './app/db/program';
import { EQUIPMENT_CATALOG } from './app/db/equipmentCatalog';
import { variations, movements } from './app/db/schema';
import { eq } from 'drizzle-orm';

function mulberry32(a: number) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = mulberry32(7);
const pick = <T,>(a: T[]): T => a[Math.floor(rng() * a.length)];
const chance = (p: number) => rng() < p;

/** variationId → is the underlying movement a compound lift */
async function compoundMap(): Promise<Map<string, { c: boolean; name: string }>> {
  const rows = await db
    .select({ id: variations.id, name: variations.name, c: movements.isCompound })
    .from(variations)
    .innerJoin(movements, eq(variations.movementId, movements.id));
  return new Map(rows.map(r => [r.id, { c: !!r.c, name: r.name }]));
}

/**
 * Names that are accessory work no matter what movement the imported dataset
 * filed them under. If one of these opens a session, the coach has handed the
 * lifter a fly instead of a bench press.
 */
const ACCESSORY_NAME = /\bfly|flye|butterfly|pec deck|pullover|shrug|kickback|adduction|abduction|pushdown/i;

interface Fail { ctx: string; day: string; detail: string }
const fails: Fail[] = [];
let sessionsChecked = 0;
const samples: string[] = [];

async function runPersona(seed: number) {
  rng = mulberry32(seed);
  resetDb();   // restores the seeded library snapshot taken once below

  const equipment = pick(['commercial_gym', 'home_gym_basic', 'bodyweight']);
  let equipmentItems = '';
  if (chance(0.45)) {
    const ids = EQUIPMENT_CATALOG.map(i => i.id).filter(() => chance(0.35));
    if (ids.length === 0) ids.push(pick(EQUIPMENT_CATALOG).id);
    equipmentItems = ids.join(',');
  }

  const profile: any = {
    daysPerWeek: pick([2, 3, 4, 5, 6]),
    splitType: pick(['coach_decides', 'upper_lower', 'push_pull_legs', 'full_body']),
    goal: pick(['hypertrophy', 'strength', 'fat_loss', 'general']),
    experience: pick(['beginner', 'intermediate', 'advanced']),
    age: pick([22, 35, 48, 60]),
    equipment, equipmentItems, trainingDays: '1,3,5',
    sessionMinutes: pick([null, 30, 45, 60, 75]),
    injuries: chance(0.3) ? ['shoulder', 'lower_back', 'knee'].filter(() => chance(0.4)).join(',') : '',
  };
  const ctx = `seed=${seed} eq=${equipment} items=[${equipmentItems}] min=${profile.sessionMinutes} `
            + `split=${profile.splitType} goal=${profile.goal} inj=[${profile.injuries}]`;

  await saveProfile(profile);
  const programId = await generateProgramForProfile(profile, null);
  await saveActiveProgramId(programId);

  const cmap = await compoundMap();
  const days = await getProgramDays(programId);

  for (const d of days) {
    const session = await getSessionForDay(d.id);
    const list = (session?.exercises ?? []) as any[];
    if (list.length === 0) continue;
    sessionsChecked++;

    const seq = list.map(e => {
      const m = cmap.get(e.variationId);
      return { name: m?.name ?? e.variationId, c: m?.c ?? false };
    });

    const firstIso = seq.findIndex(s => !s.c);
    if (firstIso >= 0) {
      const late = seq.findIndex((s, i) => i > firstIso && s.c);
      if (late >= 0) {
        fails.push({
          ctx, day: d.name,
          detail: `"${seq[late].name}" (compound, slot ${late + 1}) comes after `
                + `"${seq[firstIso].name}" (isolation, slot ${firstIso + 1})`,
        });
      }
    }

    // A misfiled accessory in the lead slot is a selection failure, not just an
    // ordering one — it means the day has no real primary lift.
    if (seq.length > 0 && ACCESSORY_NAME.test(seq[0].name)) {
      fails.push({ ctx, day: d.name, detail: `session opens with "${seq[0].name}", which is accessory work` });
    }

    if (samples.length < 6) {
      samples.push(`  ${d.name.padEnd(12)} ${seq.map(s => (s.c ? 'C' : 'i')).join('')}   ${seq.map(s => s.name).join(' → ')}`);
    }
  }
}

(async () => {
  // Seed the exercise library once and snapshot it — resetDb() then gives each
  // persona a clean user on top of the same library, which is far faster than
  // re-seeding 40 times.
  await seedLibrary(db);
  takeSnapshot();

  for (let seed = 1; seed <= 40; seed++) await runPersona(seed);

  console.log(`Checked ${sessionsChecked} generated sessions across 40 personas.\n`);
  console.log('Sample real sessions (C = compound, i = isolation):');
  for (const s of samples) console.log(s);

  if (fails.length === 0) {
    console.log('\nPASS — every generated session puts compounds before isolation work.');
  } else {
    console.log(`\n${fails.length} session(s) built out of order:\n`);
    for (const f of fails.slice(0, 12)) console.log(`  ${f.day.padEnd(12)} ${f.detail}\n    ${f.ctx}`);
    if (fails.length > 12) console.log(`  ...and ${fails.length - 12} more`);
  }
  process.exit(fails.length > 0 ? 1 : 0);
})();
