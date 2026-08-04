/**
 * The progress highlight must never overstate. A coach that manufactures
 * encouragement teaches the user to ignore it.
 */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { sessions, exercisesInSession, sets, variations } from './app/db/schema';
import { getProgressHighlight, highlightSentence } from './app/db/progressHighlight';
import { eq } from 'drizzle-orm';

let pass = 0, failN = 0;
const t = (n: string, ok: boolean, note: string) => ok ? pass++ : (failN++, console.log('FAIL:', n, '|', note));

await seedLibrary(db); takeSnapshot();

const bench = (await db.select({ id: variations.id }).from(variations).limit(1))[0].id;
let n = 0;
async function log(daysAgo: number, weight: number, reps: number, vId = bench) {
  const sid = `s${n++}`;
  const eid = `e${n++}`;
  const when = new Date(Date.now() - daysAgo * 86_400_000);
  await db.insert(sessions).values({ id: sid, programDayId: null, name: 'Test', startedAt: when, completedAt: when });
  await db.insert(exercisesInSession).values({ id: eid, sessionId: sid, variationId: vId, orderIndex: 0 });
  await db.insert(sets).values({
    id: `x${n++}`, exerciseInSessionId: eid, orderIndex: 0,
    plannedWeight: weight, plannedReps: reps, actualWeight: weight, actualReps: reps, isDone: true,
  });
}

// ── No history → nothing to say ──
resetDb(); n = 0;
t('empty_is_silent', (await getProgressHighlight()) === null, 'no data must produce no claim');

// ── Real gain over real time → reported ──
resetDb(); n = 0;
await log(60, 135, 8);
await log(5,  165, 8);
const real = await getProgressHighlight();
t('real_gain_reported', real != null && real.gainLbs > 0, 'a 30 lb gain over 8 weeks should be reported');
t('gain_is_accurate', real != null && real.fromE1rm < real.toE1rm, `${real?.fromE1rm} → ${real?.toE1rm}`);
console.log('  →', highlightSentence(real));

// ── Same-week spike → NOT a trend ──
resetDb(); n = 0;
await log(6, 135, 8);
await log(2, 165, 8);
t('recent_spike_ignored', (await getProgressHighlight()) === null,
  'two sessions 4 days apart is a good day, not progress');

// ── Tiny change → noise, not progress ──
resetDb(); n = 0;
await log(60, 200, 8);
await log(5,  202, 8);
t('noise_ignored', (await getProgressHighlight()) === null,
  'a 2 lb change over 8 weeks is measurement noise');

// ── Regression → never spun as a gain ──
resetDb(); n = 0;
await log(60, 200, 8);
await log(5,  170, 8);
t('regression_not_spun', (await getProgressHighlight()) === null,
  'getting weaker must never be reported as progress');

// ── Bodyweight work can't fake a load trend ──
resetDb(); n = 0;
await log(60, 0, 10);
await log(5,  0, 25);
t('bodyweight_no_false_claim', (await getProgressHighlight()) === null,
  'a 0 lb lift has no estimated 1RM to compare');

// ── Scoping to today's session works ──
resetDb(); n = 0;
const other = (await db.select({ id: variations.id }).from(variations).limit(2))[1].id;
await log(60, 135, 8, other);
await log(5,  185, 8, other);
t('scope_excludes_other_lifts', (await getProgressHighlight([bench])) === null,
  'a gain on a lift not in today\'s session should not be surfaced');
t('scope_includes_the_right_lift', (await getProgressHighlight([other])) != null,
  'the lift that actually improved should be found when in scope');

console.log(`\n${pass} passed, ${failN} failed`);
if (failN > 0) process.exit(1);
