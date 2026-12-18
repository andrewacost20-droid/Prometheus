import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapMove } from '../js/snap.js';
import { align, distribute, setGap, followStairs } from '../js/arrange.js';

const R = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
const ctx = (o = {}) => ({ xs: [], eyeY: () => null, tol: 0.5, ...o });

test('snaps exactly to another piece edge within tolerance', () => {
  const s = snapMove(R(10.3, 40, 20.3, 50), [R(10, 0, 20, 10)], ctx());
  assert.ok(Math.abs(s.dx + 0.3) < 1e-9);
  assert.ok(s.guides.some((g) => g.axis === 'x' && g.kind === 'edge' && g.at === 10));
});

test('no snap when nothing is near', () => {
  const s = snapMove(R(13, 40, 23, 50), [R(0, 0, 10, 10)], ctx());
  assert.equal(s.dx, 0); assert.equal(s.dy, 0);
});

test('snaps to the gap already used between other pieces', () => {
  const s = snapMove(R(25.2, 0, 35.2, 10), [R(0, 0, 10, 10), R(12.5, 0, 22.5, 10)], ctx());
  assert.ok(Math.abs(s.dx + 0.2) < 1e-9, String(s.dx));
  assert.ok(s.guides.some((g) => g.kind === 'gap' && g.label === '2.5"'));
});

test('snaps the center to eye level', () => {
  const s = snapMove(R(0, 47.2, 10, 67.2), [], ctx({ eyeY: () => 57 }));
  assert.ok(Math.abs(s.dy + 0.2) < 1e-9);
  assert.ok(s.guides.some((g) => g.kind === 'eye'));
});

test('snaps the center to extra lines such as the wall center', () => {
  const s = snapMove(R(66.8, 0, 76.8, 10), [], ctx({ xs: [72] }));
  assert.ok(Math.abs(s.dx - 0.2) < 1e-9);
});

const three = [R(0, 0, 10, 10), R(14, 3, 24, 13), R(30, 1, 40, 21)];

test('align top lines up the highest edges', () => {
  const out = align(three, 'top');
  assert.deepEqual(out.map((r) => r.y1), [21, 21, 21]);
  assert.deepEqual(out.map((r) => r.y1 - r.y0), [10, 10, 20]);
});

test('align hcenter and left', () => {
  assert.deepEqual(align(three, 'left').map((r) => r.x0), [0, 0, 0]);
  assert.deepEqual(align(three, 'hcenter').map((r) => (r.x0 + r.x1) / 2), [20, 20, 20]);
});

test('distribute makes equal gaps between first and last', () => {
  const out = distribute(three, 'x');
  assert.equal(out[1].x0 - out[0].x1, out[2].x0 - out[1].x1);
  assert.equal(out[0].x0, 0); assert.equal(out[2].x1, 40);
});

test('setGap spaces exactly and keeps the group center', () => {
  const out = setGap(three, 'x', 3);
  assert.equal(out[1].x0 - out[0].x1, 3);
  assert.equal(out[2].x0 - out[1].x1, 3);
  assert.equal((out[0].x0 + out[2].x1) / 2, 20);
});

test('followStairs puts each center at eye level above the step line', () => {
  const out = followStairs(three, (x) => x / 2, 57);
  out.forEach((r) => assert.equal((r.y0 + r.y1) / 2, (r.x0 + r.x1) / 4 + 57));
});
