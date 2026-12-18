// Snapping a moving rectangle (inches) to other pieces, guide lines and equal gaps.
import { fmtIn } from './units.js';

const AX = {
  x: { a: 'x0', b: 'x1', oa: 'y0', ob: 'y1' },
  y: { a: 'y0', b: 'y1', oa: 'x0', ob: 'x1' },
};
const mid = (r, k) => (r[AX[k].a] + r[AX[k].b]) / 2;
const overlaps = (r, o, k) => o[AX[k].oa] < r[AX[k].ob] && o[AX[k].ob] > r[AX[k].oa];

function candidates(r, others, k, ctx) {
  const { a, b } = AX[k];
  const out = [];
  const src = [r[a], mid(r, k), r[b]];
  for (const o of others) {
    for (const t of [o[a], mid(o, k), o[b]]) {
      src.forEach((s, i) => out.push({ d: t - s, g: { axis: k, at: t, kind: i === 1 && t === mid(o, k) ? 'center' : 'edge' } }));
    }
  }
  if (k === 'x') for (const t of ctx.xs || []) out.push({ d: t - mid(r, k), g: { axis: 'x', at: t, kind: 'center' } });
  if (k === 'y' && ctx.eyeY) {
    const e = ctx.eyeY(mid(r, 'x'));
    if (e != null) out.push({ d: e - mid(r, 'y'), g: { axis: 'y', at: e, kind: 'eye' } });
  }
  // Equal gaps with pieces in the same row (x) or column (y).
  const line = others.filter((o) => overlaps(r, o, k)).sort((p, q) => p[a] - q[a]);
  const gaps = [];
  for (let i = 1; i < line.length; i++) {
    const g = line[i][a] - line[i - 1][b];
    if (g > 0.01) gaps.push(g);
  }
  const c = mid(r, k);
  const before = line.filter((o) => mid(o, k) < c).sort((p, q) => q[b] - p[b])[0];
  const after = line.filter((o) => mid(o, k) > c).sort((p, q) => p[a] - q[a])[0];
  for (const g of gaps) {
    if (before) out.push({ d: before[b] + g - r[a], g: { axis: k, kind: 'gap', from: before[b], to: before[b] + g, label: fmtIn(g) } });
    if (after) out.push({ d: after[a] - g - r[b], g: { axis: k, kind: 'gap', from: after[a] - g, to: after[a], label: fmtIn(g) } });
  }
  if (before && after) {
    const g = (after[a] - before[b] - (r[b] - r[a])) / 2;
    if (g > 0.01) out.push({ d: before[b] + g - r[a], g: { axis: k, kind: 'gap', from: before[b], to: before[b] + g, label: fmtIn(g) } });
  }
  return out;
}

export function snapMove(r, others, ctx) {
  const res = { dx: 0, dy: 0, guides: [] };
  for (const k of ['x', 'y']) {
    const cs = candidates(r, others, k, ctx).filter((c) => Math.abs(c.d) <= ctx.tol);
    if (!cs.length) continue;
    const best = cs.reduce((m, c) => (Math.abs(c.d) < Math.abs(m.d) ? c : m));
    res[k === 'x' ? 'dx' : 'dy'] = best.d;
    for (const c of cs) if (Math.abs(c.d - best.d) < 1e-6) res.guides.push(c.g);
  }
  return res;
}
