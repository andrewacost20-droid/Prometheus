/**
 * Does the coach actually rotate, and does it learn what the user picks?
 */
import { prescribeCardio, cardioOptions, CardioContext } from './app/db/cardio';
import { PRESET_ITEMS } from './app/db/equipmentCatalog';

let pass = 0, failN = 0;
const t = (n: string, ok: boolean, note: string) => ok ? pass++ : (failN++, console.log('FAIL:', n, '|', note));

const gym = new Set(PRESET_ITEMS.commercial_gym);
const ctx = (o: Partial<CardioContext>): CardioContext => ({
  goal: 'general', owned: gym, trainsLegs: false, liked: new Set(), disliked: new Set(),
  isDeload: false, minutesOverride: null, recent: [], favored: new Set(), daysPerWeek: 4, ...o,
});

// Simulate 12 sessions, alternating upper/leg days, feeding history back in
const history: string[] = [];
const seq: string[] = [];
for (let i = 0; i < 12; i++) {
  const p = prescribeCardio(ctx({ goal: 'hypertrophy', trainsLegs: i % 2 === 1, recent: history }))!;
  seq.push(p.label);
  history.unshift(p.modalityId);
}
console.log('12 sessions (alternating upper/leg):');
console.log('  ' + seq.join(' → '));
const distinct = new Set(seq).size;
t('rotates_across_sessions', distinct >= 3, `only ${distinct} distinct modalities across 12 sessions`);
t('no_immediate_repeat', seq.every((v, i) => i === 0 || v !== seq[i - 1]), 'prescribed the same thing twice in a row');

// Leg days must still never get running, even while rotating
const legSeq: string[] = [];
const h2: string[] = [];
for (let i = 0; i < 8; i++) {
  const p = prescribeCardio(ctx({ goal: 'hypertrophy', trainsLegs: true, recent: h2 }))!;
  legSeq.push(p.modalityId);
  h2.unshift(p.modalityId);
}
console.log('\n8 consecutive LEG days:', legSeq.join(', '));
t('rotation_never_breaks_leg_rule', !legSeq.includes('run'),
  'rotation pushed running onto a leg day — variety must not override interference rules');

// Learned preference: user keeps choosing stairs
const favored = prescribeCardio(ctx({ goal: 'general', trainsLegs: false, favored: new Set(['stairs']) }))!;
console.log('\nUser who keeps picking stair climber →', favored.label, `("${favored.rationale}")`);
t('learns_user_preference', favored.modalityId === 'stairs', 'repeated user picks should become the default');

// ...but a stated dislike still beats a learned habit
const conflict = prescribeCardio(ctx({ favored: new Set(['stairs']), disliked: new Set(['stairs']) }))!;
t('dislike_beats_learned', conflict.modalityId !== 'stairs', 'an explicit dislike must outrank a learned habit');

// ...and leg-day rules still beat a learned habit
const legFav = prescribeCardio(ctx({ goal: 'hypertrophy', trainsLegs: true, favored: new Set(['stairs']) }))!;
console.log('Same user, but it is leg day →', legFav.label, `("${legFav.rationale}")`);

// Swap list is complete and ordered
const opts = cardioOptions(ctx({}));
t('options_listed', opts.length >= 5, `only ${opts.length} options offered`);
t('options_have_reasons', opts.every(o => o.note.length > 0), 'every option needs an explanation');

console.log(`\n${pass} passed, ${failN} failed`);
if (failN > 0) process.exit(1);
