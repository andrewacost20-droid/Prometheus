import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homography, applyH, invertH, cssMatrix3d, mulH } from '../js/geometry.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a} vs ${b}`);
const sq = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

test('square to itself is the identity', () => {
  const H = homography(sq, sq);
  const p = applyH(H, { x: 0.3, y: 0.7 });
  near(p.x, 0.3, 1e-9, 'x'); near(p.y, 0.7, 1e-9, 'y');
});

test('maps the four source corners onto the destination quad', () => {
  const src = [{ x: 0, y: 0 }, { x: 144, y: 0 }, { x: 144, y: 96 }, { x: 0, y: 96 }];
  const dst = [{ x: 100, y: 900 }, { x: 1700, y: 1000 }, { x: 1600, y: 150 }, { x: 180, y: 80 }];
  const H = homography(src, dst);
  src.forEach((s, i) => { const p = applyH(H, s); near(p.x, dst[i].x, 1e-6, 'x' + i); near(p.y, dst[i].y, 1e-6, 'y' + i); });
  // the wall's center goes to the intersection of the quad's diagonals
  const c = applyH(H, { x: 72, y: 48 });
  const [a, b, cc, d] = dst;
  const den = (a.x - cc.x) * (b.y - d.y) - (a.y - cc.y) * (b.x - d.x);
  const t = ((a.x - b.x) * (b.y - d.y) - (a.y - b.y) * (b.x - d.x)) / den;
  near(c.x, a.x + t * (cc.x - a.x), 1e-6, 'cx'); near(c.y, a.y + t * (cc.y - a.y), 1e-6, 'cy');
});

test('the inverse undoes the mapping', () => {
  const H = homography(sq, [{ x: 10, y: 20 }, { x: 300, y: 40 }, { x: 280, y: 260 }, { x: 30, y: 200 }]);
  const p = applyH(invertH(H), applyH(H, { x: 0.25, y: 0.8 }));
  near(p.x, 0.25, 1e-9, 'x'); near(p.y, 0.8, 1e-9, 'y');
});

test('cssMatrix3d of the identity', () => {
  assert.equal(cssMatrix3d([1, 0, 0, 0, 1, 0, 0, 0, 1]), 'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)');
});

test('mulH composes mappings: (A·B)(p) = A(B(p))', () => {
  const A = homography(sq, [{ x: 10, y: 20 }, { x: 300, y: 40 }, { x: 280, y: 260 }, { x: 30, y: 200 }]);
  const B = [2, 0, 5, 0, -3, 7, 0, 0, 1];
  const p = { x: 0.2, y: 0.4 };
  const want = applyH(A, applyH(B, p)), got = applyH(mulH(A, B), p);
  near(got.x, want.x, 1e-9, 'x'); near(got.y, want.y, 1e-9, 'y');
});
