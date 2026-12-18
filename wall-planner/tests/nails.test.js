import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nailPoints, nailMap } from '../js/nails.js';
import { shoppingList, shoppingText } from '../js/shopping.js';
import { newWall, newPiece } from '../js/model.js';

const flatWall = (pieces) => Object.assign(newWall({ kind: 'flat', name: 'Couch wall' }), { width: 144, height: 96, pieces });
const stairWall = (pieces) => Object.assign(newWall({ kind: 'stairs', name: 'Stairs' }), {
  stairs: { dir: 'right', lowerLen: 36, upperLen: 24, steps: 14, rise: 7.5, run: 10, landings: [], ceilBottom: null, ceilTop: null }, pieces,
});
const piece = (cx, cy, w, h, hanger) => newPiece({ kind: 'print', cx, cy, w, h, label: 'Print', hanger });

test('one hook sits at the top center minus the drop', () => {
  assert.deepEqual(nailPoints(piece(40, 60, 16, 20, { count: 1, drop: 1, spacing: 0 })), [{ x: 40, y: 69 }]);
});

test('two hooks are spaced around the center', () => {
  assert.deepEqual(nailPoints(piece(40, 60, 30, 20, { count: 2, drop: 1, spacing: 15 })), [{ x: 32.5, y: 69 }, { x: 47.5, y: 69 }]);
});

test('flat wall instructions measure from the corner and the floor', () => {
  const m = nailMap(flatWall([piece(34.375, 52.25, 16, 20, { count: 1, drop: 1, spacing: 0 })]), 'left');
  assert.equal(m.items[0].text, 'Nail 1: 34⅜" from the left corner, 61¼" up from the floor.');
  const r = nailMap(flatWall([piece(34.375, 52.25, 16, 20, { count: 1, drop: 1, spacing: 0 })]), 'right');
  assert.equal(r.items[0].text, 'Nail 1: 109⅝" from the right corner, 61¼" up from the floor.');
});

test('stair instructions measure from the step below', () => {
  const m = nailMap(stairWall([piece(104.5, 101.5, 16, 20, { count: 1, drop: 1, spacing: 0 })]), 'left');
  assert.equal(m.items[0].text, 'Nail 1: stand on step 7. From the front edge of step 7, go 8½" to the right and 58" up.');
});

test('a nail before the first step is measured on the lower floor', () => {
  const m = nailMap(stairWall([piece(24, 50, 12, 16, { count: 1, drop: 1, spacing: 0 })]), 'left');
  assert.equal(m.items[0].text, 'Nail 1: on the lower floor, 12" to the left of the first step\'s front edge, 57" up from the floor.');
});

test('nails are numbered left to right', () => {
  const m = nailMap(flatWall([piece(100, 57, 10, 10), piece(20, 57, 10, 10)]), 'left');
  assert.deepEqual(m.items.map((i) => i.x), [20, 100]);
  assert.deepEqual(m.items.map((i) => i.n), [1, 2]);
});

test('a piece hanging off a shrunk wall is flagged, not moved', () => {
  const w = flatWall([piece(140, 57, 16, 20)]);
  const m = nailMap(w, 'left');
  assert.ok(m.warnings.some((t) => t.includes('partly off the wall')));
  assert.equal(w.pieces[0].cx, 140);
});

test('missing ceiling height is called out', () => {
  const m = nailMap(stairWall([]), 'left');
  assert.ok(m.warnings.some((t) => t.toLowerCase().includes('ceiling')));
});

test('shopping groups identical frames and counts hooks', () => {
  const f = () => newPiece({ kind: 'frame', frame: { size: [16, 20], color: 'black', border: 1, mat: null } });
  const w = flatWall([f(), f(), piece(10, 57, 30, 20, { count: 2, drop: 1, spacing: 15 })]);
  const list = shoppingList([w], {});
  assert.equal(list.frames.length, 1);
  assert.equal(list.frames[0].count, 2);
  assert.equal(list.hooks, 4);
  assert.equal(list.art.length, 1);
  assert.match(shoppingText(list), /2 × 16×20 frame, black/);
});
