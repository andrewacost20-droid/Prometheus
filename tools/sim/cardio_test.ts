/**
 * Cardio prescription suite — checks that every equipment situation gets a
 * usable prescription, and that the interference rules actually bite.
 * Run after copying app sources: `npx tsx cardio_test.ts`
 */
import { prescribeCardio, CardioContext, CARDIO_MODALITIES } from './app/db/cardio';
import { PRESET_ITEMS, itemsForProfile } from './app/db/equipmentCatalog';

let pass = 0, failN = 0;
function t(name: string, ok: boolean, note: string) {
  if (ok) pass++;
  else { failN++; console.log('FAIL:', name, '|', note); }
}

const ctx = (over: Partial<CardioContext>): CardioContext => ({
  goal: 'general',
  owned: new Set(['outdoor']),
  trainsLegs: false,
  liked: new Set(),
  disliked: new Set(),
  isDeload: false,
  minutesOverride: null,
  recent: [],
  favored: new Set(),
  daysPerWeek: 4,
  ...over,
});

// ── Coverage: every setup a real user could have ──────────────────────────
const SETUPS: Array<[string, string[]]> = [
  ['commercial gym',      PRESET_ITEMS.commercial_gym],
  ['home gym basic',      PRESET_ITEMS.home_gym_basic],
  ['bodyweight',          PRESET_ITEMS.bodyweight],
  ['outdoor only',        ['outdoor']],
  ['treadmill only',      ['treadmill']],
  ['bike only',           ['stationary_bike']],
  ['rower only',          ['rower']],
  ['elliptical only',     ['elliptical']],
  ['jump rope only',      ['jump_rope']],
  ['stair climber only',  ['stair_climber']],
  ['apartment, no gear',  ['outdoor', 'resistance_bands']],
  ['hotel room',          ['outdoor', 'dumbbells']],
];

for (const [label, items] of SETUPS) {
  for (const goal of ['strength', 'hypertrophy', 'fat_loss', 'general']) {
    for (const legs of [true, false]) {
      const p = prescribeCardio(ctx({ owned: new Set(items), goal, trainsLegs: legs }));
      t(`coverage_${label}_${goal}_legs${legs}`,
        !!p && p.minutes > 0 && !!p.label,
        `${label} / ${goal} / legs=${legs} produced no prescription`);
    }
  }
}

// Genuinely nothing → no prescription rather than a fake one
t('no_equipment_returns_null',
  prescribeCardio(ctx({ owned: new Set() })) === null,
  'owning nothing should yield null, not an unusable suggestion');

// ── Interference rules ────────────────────────────────────────────────────
const gym = new Set(PRESET_ITEMS.commercial_gym);

t('leg_day_avoids_high_impact',
  prescribeCardio(ctx({ owned: gym, goal: 'hypertrophy', trainsLegs: true }))!.modalityId !== 'run',
  'after training legs the coach should not prescribe running');

t('strength_goal_avoids_running',
  prescribeCardio(ctx({ owned: gym, goal: 'strength', trainsLegs: false }))!.modalityId !== 'run',
  'running interferes most with strength adaptations');

t('upper_day_allows_more',
  prescribeCardio(ctx({ owned: gym, goal: 'general', trainsLegs: false }))!.minutes > 0,
  'upper-body days should still get a prescription');

t('disliked_is_avoided',
  prescribeCardio(ctx({ owned: gym, disliked: new Set(['run', 'row', 'stairs']) }))!.modalityId
    ? !['run', 'row', 'stairs'].includes(
        prescribeCardio(ctx({ owned: gym, disliked: new Set(['run', 'row', 'stairs']) }))!.modalityId)
    : false,
  'disliked modalities should lose to anything else available');

t('liked_wins',
  prescribeCardio(ctx({ owned: gym, liked: new Set(['row']), goal: 'general' }))!.modalityId === 'row',
  'a liked modality should outrank the default');

t('disliked_still_returns_something',
  prescribeCardio(ctx({
    owned: new Set(['rower']),
    disliked: new Set(CARDIO_MODALITIES.map(m => m.id)),
  })) !== null,
  'disliking everything should still yield the least-bad option, not nothing');

// ── Dose ──────────────────────────────────────────────────────────────────
const strengthMin = prescribeCardio(ctx({ owned: gym, goal: 'strength' }))!.minutes;
const fatLossMin  = prescribeCardio(ctx({ owned: gym, goal: 'fat_loss' }))!.minutes;
t('strength_gets_least_cardio', strengthMin < fatLossMin,
  `strength (${strengthMin}m) should be dosed below fat loss (${fatLossMin}m)`);

t('deload_cuts_cardio',
  prescribeCardio(ctx({ owned: gym, goal: 'fat_loss', isDeload: true }))!.minutes < fatLossMin,
  'a deload week should reduce cardio too — cardio is load');

t('user_override_respected',
  prescribeCardio(ctx({ owned: gym, goal: 'strength', minutesOverride: 45 }))!.minutes === 45,
  'the user\'s own duration should win over the goal default');

// ── Preset sanity: outdoor reaches everyone ───────────────────────────────
for (const preset of ['commercial_gym', 'home_gym_basic', 'bodyweight']) {
  t(`preset_${preset}_has_cardio_option`,
    prescribeCardio(ctx({ owned: itemsForProfile(preset, '') })) !== null,
    `${preset} users must have at least one cardio option`);
}

console.log(`\n${pass} passed, ${failN} failed`);
if (failN > 0) process.exit(1);
