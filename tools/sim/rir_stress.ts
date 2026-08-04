import { calcProgression, LastPerformance } from './app/db/progression';

// Simulate a lifter whose true 8-rep capacity is `cap`. They hit target reps,
// and rate honestly based on how close the load is to capacity.
function run(cap: number, mv: string, label: string) {
  let w = Math.max(5, Math.round(cap * 0.5 / 5) * 5), prev: LastPerformance | null = null, last: LastPerformance | null = null;
  let peak = 0, overreach = 0;
  for (let s = 0; s < 60; s++) {
    const g = calcProgression(last, 6, 10, mv, w, prev ?? undefined);
    w = g.weight || w;
    peak = Math.max(peak, w);
    if (w > cap * 1.15) overreach++;
    // reps achievable at this load
    const ratio = w / cap;
    const reps = Math.max(1, Math.min(12, Math.round(g.targetReps - (ratio - 1) * 30)));
    // honest rating: how many left
    const left = Math.max(0, Math.round((1 - ratio) * 25));
    const rating = left >= 5 ? 1 : left >= 4 ? 2 : left >= 3 ? 3 : left >= 1 ? 4 : 5;
    prev = last;
    last = { weight: w, reps: [reps, reps, Math.max(1, reps - 1)], rating, note: null, startedAt: Date.now() - 3 * 86400000 };
  }
  const verdict = overreach === 0 && peak <= cap * 1.15 ? 'OK' : 'RUNAWAY';
  console.log(`${verdict.padEnd(8)} ${label.padEnd(28)} true cap ${cap} → settled peak ${peak} (${(peak/cap*100).toFixed(0)}% of cap), ${overreach} overreach sessions`);
  return verdict === 'OK';
}

let ok = true;
ok = run(135, 'mv_horiz_push', 'novice bench, cap 135')   && ok;
ok = run(315, 'mv_squat',      'strong squat, cap 315')   && ok;
ok = run(60,  'mv_horiz_push', 'tiny loads, cap 60')      && ok;
ok = run(225, 'mv_hinge',      'deadlift, cap 225')       && ok;
ok = run(25,  'mv_lateral',    'lateral raise, cap 25')   && ok;
console.log(ok ? '\nNo runaway loading — Rule 2a converges to true capacity.' : '\nRUNAWAY DETECTED');
