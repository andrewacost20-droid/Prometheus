function round5(n: number) { return Math.round(n / 5) * 5; }
// CURRENT logic, copied from WorkoutScreen
function buildWarmups(workingWeight: number, isCompound: boolean) {
  if (!isCompound || workingWeight < 60) return [];
  return [
    { w: round5(workingWeight * 0.5),  r: 8 },
    { w: round5(workingWeight * 0.75), r: 4 },
  ];
}
console.log('CURRENT warm-ups:');
for (const wt of [65, 95, 135, 185, 225, 315, 405]) {
  const wu = buildWarmups(wt, true);
  const jump = wu.length ? wt - wu[wu.length - 1].w : 0;
  console.log(`  working ${String(wt).padStart(3)} → ${wu.map(x => `${x.w}x${x.r}`).join(', ').padEnd(24)} then jump ${jump} lbs to the work set`);
}
console.log('\n  isolation (any weight):', JSON.stringify(buildWarmups(200, false)));
console.log('  light compound (50 lb):', JSON.stringify(buildWarmups(50, true)));
