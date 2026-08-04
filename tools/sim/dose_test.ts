/**
 * Cardio dose: does the weekly total land where the guidelines say, and is the
 * per-session number stable for a given user?
 */
import { prescribeCardio, cardioMinutesFor, weeklyCardioTarget, cardioMinutesInBudget,
         CardioContext, WHO_WEEKLY_MODERATE_MIN_LOW, ACSM_WEIGHT_LOSS_MIN } from './app/db/cardio';
import { PRESET_ITEMS } from './app/db/equipmentCatalog';

let pass = 0, failN = 0;
const t = (n: string, ok: boolean, note: string) => ok ? pass++ : (failN++, console.log('FAIL:', n, '|', note));

const gym = new Set(PRESET_ITEMS.commercial_gym);
const ctx = (o: Partial<CardioContext>): CardioContext => ({
  goal: 'general', owned: gym, trainsLegs: false, liked: new Set(), disliked: new Set(),
  isDeload: false, minutesOverride: null, recent: [], favored: new Set(), daysPerWeek: 4, ...o,
});

console.log('goal          days  per session   weekly total   reference');
for (const goal of ['strength', 'hypertrophy', 'general', 'fat_loss']) {
  for (const days of [2, 3, 4, 5, 6]) {
    const per = cardioMinutesFor(goal, null, false, days);
    const wk  = weeklyCardioTarget(goal, null, days);
    const ref = goal === 'fat_loss' ? `ACSM ${ACSM_WEIGHT_LOSS_MIN}`
              : goal === 'general'  ? `WHO ${WHO_WEEKLY_MODERATE_MIN_LOW}`
              : 'below WHO by design';
    console.log(`${goal.padEnd(14)}${String(days).padEnd(6)}${String(per).padEnd(14)}${String(wk).padEnd(15)}${ref}`);
  }
}

// Per-session is stable for a given user
for (const goal of ['strength', 'hypertrophy', 'general', 'fat_loss']) {
  const a = prescribeCardio(ctx({ goal, trainsLegs: true }))!.minutes;
  const b = prescribeCardio(ctx({ goal, trainsLegs: false }))!.minutes;
  t(`stable_${goal}`, a === b, `${goal}: ${a} vs ${b} — must not vary by day`);
}

// Never exceeds the interference band
for (const goal of ['strength', 'hypertrophy', 'general', 'fat_loss']) {
  for (const days of [2, 3, 4, 5, 6]) {
    t(`under_interference_cap_${goal}_${days}`, cardioMinutesFor(goal, null, false, days) <= 35,
      'no session should reach the 30-45 min band where interference bites');
  }
}

// Goal ordering preserved at every frequency
for (const days of [2, 3, 4, 5, 6]) {
  const s = cardioMinutesFor('strength', null, false, days);
  const h = cardioMinutesFor('hypertrophy', null, false, days);
  const f = cardioMinutesFor('fat_loss', null, false, days);
  t(`ordering_${days}days`, s <= h && h <= f, `strength ${s} / hypertrophy ${h} / fat_loss ${f}`);
}

// Fewer training days → longer blocks (same weekly dose, fewer slots)
t('fewer_days_longer_blocks',
  cardioMinutesFor('general', null, false, 2) > cardioMinutesFor('general', null, false, 6),
  'a 2-day lifter should get longer cardio than a 6-day lifter');

// General fitness reaches the WHO floor where frequency allows
t('general_meets_who_at_5plus',
  weeklyCardioTarget('general', null, 5) >= WHO_WEEKLY_MODERATE_MIN_LOW,
  `5-day general user gets ${weeklyCardioTarget('general', null, 5)} min/wk, WHO floor is ${WHO_WEEKLY_MODERATE_MIN_LOW}`);

// Lifting-focused goals are deliberately BELOW the health floor — assert the
// intent so nobody "fixes" it later thinking it's a bug.
t('strength_below_who_by_design',
  weeklyCardioTarget('strength', null, 4) < WHO_WEEKLY_MODERATE_MIN_LOW,
  'strength cardio is intentionally under the WHO floor');

// Deload applied exactly once
const full   = cardioMinutesFor('general', null, false, 4);
const deload = cardioMinutesFor('general', null, true, 4);
t('deload_once', deload === Math.max(10, Math.round(full * 0.6)),
  `expected ${Math.max(10, Math.round(full * 0.6))}, got ${deload}`);

// ...including through the program's budget path, which is where it doubled
const prof = { goal: 'general', daysPerWeek: 4, cardioEnabled: true, cardioPlacement: 'finisher', cardioMinutes: null, sessionMinutes: 60 };
const viaProgram = prescribeCardio(ctx({
  goal: 'general', daysPerWeek: 4, isDeload: true,
  minutesOverride: cardioMinutesInBudget(prof, false),
}))!.minutes;
t('no_double_deload', viaProgram === deload,
  `program path gave ${viaProgram}, direct gave ${deload} — deload applied twice`);

// User override still wins
t('override_wins', prescribeCardio(ctx({ goal: 'strength', minutesOverride: 40 }))!.minutes === 40,
  'an explicit duration should override the derived dose');

console.log(`\n${pass} passed, ${failN} failed`);
if (failN > 0) process.exit(1);
