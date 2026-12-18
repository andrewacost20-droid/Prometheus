// Group tools: align, distribute, set an exact gap, follow the stairs.
const K = { x: ['x0', 'x1'], y: ['y0', 'y1'] };
const shift = (r, dx, dy) => ({ ...r, x0: r.x0 + dx, x1: r.x1 + dx, y0: r.y0 + dy, y1: r.y1 + dy });

export function align(rects, mode) {
  const minX = Math.min(...rects.map((r) => r.x0)), maxX = Math.max(...rects.map((r) => r.x1));
  const minY = Math.min(...rects.map((r) => r.y0)), maxY = Math.max(...rects.map((r) => r.y1));
  return rects.map((r) => {
    switch (mode) {
      case 'left': return shift(r, minX - r.x0, 0);
      case 'right': return shift(r, maxX - r.x1, 0);
      case 'hcenter': return shift(r, (minX + maxX) / 2 - (r.x0 + r.x1) / 2, 0);
      case 'top': return shift(r, 0, maxY - r.y1);
      case 'bottom': return shift(r, 0, minY - r.y0);
      case 'vmiddle': return shift(r, 0, (minY + maxY) / 2 - (r.y0 + r.y1) / 2);
      default: return r;
    }
  });
}

function place(rects, axis, startAt, gap) {
  const [a, b] = K[axis];
  const order = rects.map((r, i) => i).sort((i, j) => rects[i][a] - rects[j][a]);
  const out = rects.slice();
  let p = startAt;
  for (const i of order) {
    const r = rects[i], d = p - r[a];
    out[i] = axis === 'x' ? shift(r, d, 0) : shift(r, 0, d);
    p += r[b] - r[a] + gap;
  }
  return out;
}

export function distribute(rects, axis) {
  if (rects.length < 3) return rects.slice();
  const [a, b] = K[axis];
  const start = Math.min(...rects.map((r) => r[a])), end = Math.max(...rects.map((r) => r[b]));
  const sizes = rects.reduce((s, r) => s + r[b] - r[a], 0);
  return place(rects, axis, start, (end - start - sizes) / (rects.length - 1));
}

export function setGap(rects, axis, gap) {
  const [a, b] = K[axis];
  const start = Math.min(...rects.map((r) => r[a])), end = Math.max(...rects.map((r) => r[b]));
  const total = rects.reduce((s, r) => s + r[b] - r[a], 0) + gap * (rects.length - 1);
  return place(rects, axis, (start + end) / 2 - total / 2, gap);
}

export function followStairs(rects, lineY, eye) {
  return rects.map((r) => {
    const cx = (r.x0 + r.x1) / 2;
    return shift(r, 0, lineY(cx) + eye - (r.y0 + r.y1) / 2);
  });
}
