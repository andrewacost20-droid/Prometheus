/**
 * Does the duration actually move with the day's lifting load? And does rest-day
 * detection agree with the user's stated training days?
 */
import { prescribeCardio, CardioContext } from './app/db/cardio';
import { isRestDay, daysUntilNextTrainingDay, restDayNote } from './app/db/restday';
import { PRESET_ITEMS } from './app/db/equipmentCatalog';

let pass = 0, failN = 0;
const t = (n: string, ok: boolean, note: string) => ok ? pass++ : (failN++, console.log('FAIL:', n, '|', note));

const gym = new Set(PRESET_ITEMS.commercial_gym);
const ctx = (o: Partial<CardioContext>): CardioContext => ({
  goal: 'general', owned: gym, trainsLegs: false, liked: new Set(), disliked: new Set(),
  isDeload: false, minutesOverride: null, recent: [], favored: new Set(), daysPerWeek: 4, ...o,
});

console.log('Duration by goal (stable — the goal is what the user chose):');
for (const goal of ['strength', 'hypertrophy', 'general', 'fat_loss']) {
  const legs  = prescribeCardio(ctx({ goal, trainsLegs: true }))!;
  const upper = prescribeCardio(ctx({ goal, trainsLegs: false }))!;
  console.log(`  ${goal.padEnd(12)} leg day: ${String(legs.minutes).padStart(2)} min ${legs.label.padEnd(14)} | upper day: ${String(upper.minutes).padStart(2)} min ${upper.label}`);
  t(`duration_stable_${goal}`, legs.minutes === upper.minutes,
    `${goal} gave ${legs.minutes} on legs vs ${upper.minutes} on upper — duration should not vary by day`);
}

// The MODALITY still adapts to the day, which is the part that should adapt
const legPick   = prescribeCardio(ctx({ goal: 'hypertrophy', trainsLegs: true }))!;
t('modality_still_adapts_to_day', legPick.modalityId !== 'run',
  'the day should still decide WHICH cardio, just not how long');

// Goal ordering holds
const mins = (g: string) => prescribeCardio(ctx({ goal: g }))!.minutes;
t('goal_ordering', mins('strength') < mins('hypertrophy') && mins('hypertrophy') < mins('general') && mins('general') < mins('fat_loss'),
  'strength < hypertrophy < general < fat_loss');

// Only a deload or an explicit override moves it
t('deload_moves_it', prescribeCardio(ctx({ goal: 'hypertrophy', isDeload: true }))!.minutes < mins('hypertrophy'),
  'a deload week should still cut cardio');
t('override_moves_it', prescribeCardio(ctx({ goal: 'hypertrophy', minutesOverride: 40 }))!.minutes === 40,
  'the user\'s own duration should still win');

console.log('\nRest-day detection (training days = Mon, Tue, Thu, Fri → "1,2,4,5"):');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// 2026-07-26 is a Sunday
for (let i = 0; i < 7; i++) {
  const d = new Date(2026, 6, 26 + i, 12, 0, 0);
  const rest = isRestDay('1,2,4,5', d);
  console.log(`  ${DAYS[d.getDay()]}  ${rest ? 'REST' : 'train'}${rest ? `  → next in ${daysUntilNextTrainingDay('1,2,4,5', d)} day(s)` : ''}`);
}
t('wednesday_is_rest', isRestDay('1,2,4,5', new Date(2026, 6, 29, 12, 0, 0)), 'Wed must read as a rest day');
t('thursday_is_training', !isRestDay('1,2,4,5', new Date(2026, 6, 30, 12, 0, 0)), 'Thu must read as a training day');
t('no_days_set_never_rest', !isRestDay('', new Date()), 'if no days were chosen, do not invent rest days');
t('no_days_set_null', !isRestDay(null, new Date()), 'null training days must not crash or block');
t('note_is_short', restDayNote('1,2,4,5', new Date(2026, 6, 29)).length < 140, 'the rest note should stay brief');
t('note_names_next_day', /tomorrow|Thursday/i.test(restDayNote('1,2,4,5', new Date(2026, 6, 29))),
  'the note should say when they are back');

console.log(`\n${pass} passed, ${failN} failed`);
if (failN > 0) process.exit(1);
