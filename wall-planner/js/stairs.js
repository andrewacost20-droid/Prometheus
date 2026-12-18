// Geometry of a stair wall, in inches. x along the wall from its left end,
// y up from the lower floor. Internally u runs from the wall's lower end.

export const UNMEASURED_CEILING = 96;

function interp(pts, u) {
  if (u <= pts[0].x) return pts[0].y;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (u <= b.x) return b.x === a.x ? b.y : a.y + ((u - a.x) / (b.x - a.x)) * (b.y - a.y);
  }
  return pts[pts.length - 1].y;
}

export function stairGeom(st) {
  const { steps: N, rise, run, lowerLen, upperLen } = st;
  const landing = new Map((st.landings || []).map((l) => [l.afterStep, l.length]));
  const us = [lowerLen];
  for (let k = 1; k < N; k++) us.push(us[k - 1] + (landing.get(k) ?? run));
  const width = us[N - 1] + upperLen;
  const topLevel = N * rise;
  const mirror = st.dir === 'left';
  const toU = (x) => (mirror ? width - x : x);
  const toX = toU;

  // Nosing line in u: floor, up through each nosing, flat across landings, top floor.
  const line = [{ x: us[0] - run, y: 0 }];
  for (let k = 1; k <= N; k++) {
    if (k > 1 && landing.has(k - 1)) line.push({ x: us[k - 1] - run, y: (k - 1) * rise });
    line.push({ x: us[k - 1], y: k * rise });
  }
  const lineU = (u) => interp(line, u);

  const ceilingMeasured = st.ceilBottom != null && st.ceilTop != null;
  const ceil = ceilingMeasured
    ? [{ x: us[0], y: st.ceilBottom }, { x: us[N - 1], y: topLevel + st.ceilTop }]
    : null;
  const topU = (u) => (ceil ? interp(ceil, u) : lineU(u) + UNMEASURED_CEILING);

  const outlineU = [{ x: 0, y: 0 }, { x: us[0], y: 0 }];
  for (let k = 1; k <= N; k++) {
    outlineU.push({ x: us[k - 1], y: k * rise });
    outlineU.push({ x: k < N ? us[k] : width, y: k * rise });
  }
  outlineU.push({ x: width, y: 0 });
  const outline = (mirror ? outlineU.map((p) => ({ x: width - p.x, y: p.y })).reverse() : outlineU);

  const height = Math.max(...[0, width, ...us].map(topU));

  return {
    width,
    topLevel,
    height,
    ceilingMeasured,
    nosings: us.map((u, i) => ({ x: toX(u), y: (i + 1) * rise })),
    lineY: (x) => lineU(toU(x)),
    topY: (x) => topU(toU(x)),
    outline,
    stepBelow(x) {
      const u = toU(x);
      let k = 0;
      while (k < N && us[k] <= u + 1e-9) k++;
      return { step: k, nosingX: toX(k ? us[k - 1] : us[0]), surfaceY: k * rise };
    },
  };
}
