/**
 * Does the user's inside/on-top choice actually change the lifting budget?
 */
import { liftingMinutes, cardioMinutesInBudget, cardioNeedsOwnDay, MEANINGFUL_CARDIO_MIN } from './app/db/cardio';
const maxExercisesForMinutes = (m: number | null) => m == null ? Number.MAX_SAFE_INTEGER : m >= 75 ? Number.MAX_SAFE_INTEGER : m >= 60 ? 5 : m >= 45 ? 4 : 3;
import { cardioMinutesFor } from './app/db/cardio';

let pass = 0, failN = 0;
const t = (n: string, ok: boolean, note: string) => ok ? pass++ : (failN++, console.log('FAIL:', n, '|', note));

const P = (o: any) => ({ sessionMinutes: 60, cardioEnabled: true, cardioPlacement: 'finisher', cardioMinutes: null, goal: 'general', ...o });

console.log('goal        budget  placement          lifting  exercises  cardio  total');
for (const goal of ['strength', 'hypertrophy', 'general', 'fat_loss']) {
  for (const placement of ['finisher', 'finisher_within']) {
    for (const budget of [30, 45, 60, 90]) {
      const p = P({ goal, cardioPlacement: placement, sessionMinutes: budget });
      const lift = liftingMinutes(p);
      const ex = maxExercisesForMinutes(lift);
      const cardio = cardioMinutesInBudget(p, false);
      const exStr = ex > 100 ? 'no cap' : String(ex);
      console.log(`${goal.padEnd(12)}${String(budget).padEnd(8)}${placement.padEnd(19)}${String(lift).padEnd(9)}${exStr.padEnd(11)}${String(cardio).padEnd(8)}${(lift ?? 0) + cardio}`);
    }
  }
}

// On-top never reduces lifting time
for (const budget of [30, 45, 60, 90]) {
  t(`ontop_preserves_${budget}`,
    liftingMinutes(P({ sessionMinutes: budget, cardioPlacement: 'finisher' })) === budget,
    'on-top must leave the lifting budget untouched');
}

// Inside always reduces it (until the floor)
t('within_reduces_60',
  liftingMinutes(P({ sessionMinutes: 60, cardioPlacement: 'finisher_within' }))! < 60,
  'inside-my-time must carve cardio out of the budget');

// The floor protects the session from being starved
t('floor_holds',
  liftingMinutes(P({ sessionMinutes: 30, cardioPlacement: 'finisher_within', cardioMinutes: 60 })) === 25,
  'a huge cardio block must not reduce lifting below the 25 min floor');

// Cardio off → budget untouched regardless of placement
t('cardio_off_ignores_placement',
  liftingMinutes(P({ cardioEnabled: false, cardioPlacement: 'finisher_within' })) === 60,
  'with cardio off, placement must not affect the budget');

// Separate days never touch the session budget
t('separate_days_dont_reduce',
  liftingMinutes(P({ cardioPlacement: 'separate' })) === 60,
  'cardio on its own days must not shrink a lifting session');

// No stated budget → no cap either way
t('null_budget_stays_null',
  liftingMinutes(P({ sessionMinutes: null, cardioPlacement: 'finisher_within' })) === null,
  'no budget means no cap');

// The 30-min user who wants cardio inside still gets a real session
const tight = liftingMinutes(P({ sessionMinutes: 30, cardioPlacement: 'finisher_within', goal: 'fat_loss' }));
t('tight_user_still_trains', maxExercisesForMinutes(tight) >= 3,
  `30 min with cardio inside gave only ${maxExercisesForMinutes(tight)} exercises`);

// "Inside my time" must actually mean inside my time — cardio absorbs the
// lifting floor rather than the total quietly overrunning.
for (const goal of ['strength', 'hypertrophy', 'general', 'fat_loss']) {
  for (const budget of [30, 45, 60, 90]) {
    const p = P({ goal, sessionMinutes: budget, cardioPlacement: 'finisher_within' });
    const total = liftingMinutes(p)! + cardioMinutesInBudget(p, false);
    t(`within_respects_total_${goal}_${budget}`, total <= budget,
      `${goal} @ ${budget} min came to ${total} min total`);
  }
}

// Cardio is either a real block or moved off the day — never a token amount
for (const goal of ['strength', 'hypertrophy', 'general', 'fat_loss']) {
  for (const budget of [25, 30, 35, 40, 45, 60, 90]) {
    const p = P({ goal, sessionMinutes: budget, cardioPlacement: 'finisher_within' });
    const m = cardioMinutesInBudget(p, false);
    t(`no_token_cardio_${goal}_${budget}`, m === 0 || m >= MEANINGFUL_CARDIO_MIN,
      `${goal} @ ${budget} min gave a ${m}-minute block — below the meaningful floor`);
    // If it's 0, the user must be flagged for off-day cardio instead
    if (m === 0) {
      t(`routed_off_day_${goal}_${budget}`, cardioNeedsOwnDay(p),
        'a session with no room for cardio must route it to off days');
    }
  }
}

// Anyone with room gets a real block, not a rounding artefact
t('sixty_min_gets_real_block',
  cardioMinutesInBudget(P({ sessionMinutes: 60, cardioPlacement: 'finisher_within', goal: 'general' }), false) >= 10,
  'a 60-minute session has room for meaningful cardio');

console.log(`\n${pass} passed, ${failN} failed`);
if (failN > 0) process.exit(1);
