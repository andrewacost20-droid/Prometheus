/**
 * Contradiction audit — does the app ever promise a user something it cannot
 * deliver? Sweeps the full intake space and checks the session actually fits
 * the time the user said they had.
 */
import { maxExercisesForMinutes, exerciseCostSec } from './app/db/program';
import { liftingMinutes, cardioMinutesInBudget, cardioMinutesFor, weeklyCardioTarget,
         cardioNeedsOwnDay, MEANINGFUL_CARDIO_MIN } from './app/db/cardio';

const GOALS       = ['strength', 'hypertrophy', 'fat_loss', 'general'];
const EXPS        = ['beginner', 'intermediate', 'advanced'];
const DAYS        = [2, 3, 4, 5, 6];
const BUDGETS     = [30, 45, 60, 75, 90, null];
const PLACEMENTS  = ['none', 'finisher', 'finisher_within', 'separate', 'both'];
const AGES        = [25, 60];
const SPLITS      = ['coach_decides', 'upper_lower', 'push_pull_legs', 'full_body'];

/**
 * Uses the app's OWN cost function rather than a reimplementation. The audit
 * previously carried a duplicate formula, and when the generator's set floor
 * changed the two drifted apart and the audit reported 132 phantom failures.
 * One source of truth or none.
 */
function estimateLiftingSec(goal: string, exp: string, age: number, exCount: number, liftMins: number | null) {
  let sec = 0;
  for (let i = 0; i < exCount; i++) {
    const isCompound = i < Math.ceil(exCount / 2);   // templates front-load compounds
    sec += exerciseCostSec(goal, exp, age, liftMins, isCompound);
  }
  return sec;
}

interface Issue { kind: string; detail: string }
const issues: Issue[] = [];
let checked = 0;

for (const goal of GOALS) for (const exp of EXPS) for (const days of DAYS)
for (const budget of BUDGETS) for (const placement of PLACEMENTS) for (const age of AGES)
for (const split of SPLITS) {
  checked++;
  const profile = {
    goal, experience: exp, daysPerWeek: days, sessionMinutes: budget, age, splitType: split,
    cardioEnabled: placement !== 'none',
    cardioPlacement: placement === 'none' ? null : placement,
    cardioMinutes: null,
  };

  const lift   = liftingMinutes(profile);
  const exCap  = maxExercisesForMinutes(lift, goal, age, exp);
  const exCount = Math.min(exCap, 6);                       // templates cap out around 6
  const liftMin = Math.round(estimateLiftingSec(goal, exp, age, exCount, lift) / 60);

  const onLiftDay = placement === 'finisher' || placement === 'finisher_within' || placement === 'both';
  const cardioMin = onLiftDay ? cardioMinutesInBudget(profile, false) : 0;
  const tag = `${goal}/${exp}/${days}d/${budget ?? 'no cap'}min/${placement}/age${age}/${split}`;

  // 1. Lifting alone must fit the LIFTING budget (with 10 min slack for warm-ups)
  if (lift != null && liftMin > lift + 10) {
    issues.push({ kind: 'lifting overruns its budget', detail: `${tag}: ~${liftMin} min of lifting vs ${lift} min available` });
  }

  // 2. "inside my time" must not exceed the total the user stated
  if (placement === 'finisher_within' && budget != null && liftMin + cardioMin > budget + 10) {
    issues.push({ kind: '"inside my time" overruns the stated total', detail: `${tag}: ~${liftMin}+${cardioMin} = ${liftMin + cardioMin} vs ${budget}` });
  }

  // 3. Cardio is either a real block or explicitly moved off the day — a token
  //    5-minute prescription is a coaching failure even if the arithmetic works.
  if (onLiftDay && cardioMin > 0 && cardioMin < MEANINGFUL_CARDIO_MIN) {
    issues.push({ kind: 'token cardio block', detail: `${tag}: ${cardioMin} min` });
  }

  // 4. Nobody should ever get zero exercises
  if (exCount < 1) issues.push({ kind: 'no exercises', detail: tag });

  // 5. Every cardio-enabled user must get cardio SOMEWHERE — either in the
  //    session, or routed to their off days when the session has no room.
  const offDayFallback = cardioNeedsOwnDay(profile);
  const getsCardioSomewhere = placement === 'none' ? true
    : onLiftDay ? (cardioMin > 0 || offDayFallback)
    : true;   // 'separate' / 'both' → rest-day path, reported below
  if (!getsCardioSomewhere) issues.push({ kind: 'cardio enabled but never prescribed', detail: tag });

  // 5b. If it was moved off the day, the off-day dose must itself be meaningful
  if (offDayFallback) {
    const offDay = cardioMinutesFor(goal, null, false, days);
    if (offDay < MEANINGFUL_CARDIO_MIN) {
      issues.push({ kind: 'off-day cardio is also too short', detail: `${tag}: ${offDay} min` });
    }
    if (7 - days < 1) {
      issues.push({ kind: 'cardio moved off-day but no off days exist', detail: `${tag}: trains ${days}/7 days` });
    }
  }

  // 6. Weekly cardio must be a sane number
  if (placement !== 'none') {
    const wk = weeklyCardioTarget(goal, null, days);
    if (wk <= 0 || wk > 400) issues.push({ kind: 'implausible weekly cardio', detail: `${tag}: ${wk} min/wk` });
  }
}

console.log(`Checked ${checked} intake combinations.\n`);
if (issues.length === 0) {
  console.log('No contradictions found.');
} else {
  const byKind = new Map<string, Issue[]>();
  for (const i of issues) {
    if (!byKind.has(i.kind)) byKind.set(i.kind, []);
    byKind.get(i.kind)!.push(i);
  }
  for (const [kind, list] of byKind) {
    console.log(`${kind} — ${list.length} case(s)`);
    for (const i of list.slice(0, 6)) console.log(`   ${i.detail}`);
    if (list.length > 6) console.log(`   ...and ${list.length - 6} more`);
    console.log();
  }
}

// Separate-days users: does the rest-day path cover them?
console.log('Rest-day cardio (placement = separate):');
for (const goal of GOALS) {
  for (const days of [3, 4, 5]) {
    const per = cardioMinutesFor(goal, null, false, days);
    console.log(`  ${goal.padEnd(12)} ${days} training days → ${7 - days} rest days x ${per} min = ${(7 - days) * per} min/wk`);
  }
}
process.exit(issues.length > 0 ? 1 : 0);
