import { prescribeCardio, CARDIO_MODALITIES } from './app/db/cardio';
import { PRESET_ITEMS } from './app/db/equipmentCatalog';

const gym = new Set(PRESET_ITEMS.commercial_gym);
const base = { owned: gym, liked: new Set<string>(), disliked: new Set<string>(), isDeload: false, minutesOverride: null };

console.log('SAME USER (hypertrophy, full gym), DIFFERENT DAYS:');
for (const [day, legs] of [['Push day (chest/shoulders)', false], ['Leg day (squat/RDL)', true]] as [string, boolean][]) {
  const p = prescribeCardio({ ...base, goal: 'hypertrophy', trainsLegs: legs })!;
  console.log(`  ${day.padEnd(28)} → ${p.minutes}m ${p.label.padEnd(15)} "${p.rationale}"`);
}

console.log('\nSAME LEG DAY, DIFFERENT GOALS:');
for (const goal of ['strength', 'hypertrophy', 'general', 'fat_loss']) {
  const p = prescribeCardio({ ...base, goal, trainsLegs: true })!;
  console.log(`  ${goal.padEnd(12)} → ${p.minutes}m ${p.label.padEnd(15)} "${p.rationale}"`);
}

console.log('\nSAME USER, DIFFERENT EQUIPMENT (upper day, general):');
for (const [label, items] of [['Commercial gym', PRESET_ITEMS.commercial_gym], ['Home gym', PRESET_ITEMS.home_gym_basic],
                              ['Bodyweight only', PRESET_ITEMS.bodyweight], ['Bike in garage', ['stationary_bike']]] as [string,string[]][]) {
  const p = prescribeCardio({ ...base, owned: new Set(items), goal: 'general', trainsLegs: false })!;
  console.log(`  ${label.padEnd(16)} → ${p.minutes}m ${p.label}`);
}

console.log('\nRANKING ON A LEG DAY (hypertrophy) — what got rejected and why:');
const scored = CARDIO_MODALITIES.map(m => {
  const p = prescribeCardio({ ...base, goal: 'hypertrophy', trainsLegs: true, liked: new Set([m.id]) })!;
  return { m, picked: p.modalityId === m.id };
});
for (const { m } of scored) {
  const flags = [m.isRunning ? 'running' : '', m.legImpact === 'high' ? 'high leg impact' : m.legImpact === 'medium' ? 'medium leg impact' : 'low impact'].filter(Boolean);
  console.log(`  ${m.label.padEnd(16)} ${flags.join(', ')}`);
}
