import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, wallContext, httpsLink } from '../js/ops.js';
import { newWall, newPiece } from '../js/model.js';

const wall = () => {
  const w = Object.assign(newWall({ kind: 'flat', name: 'Couch wall' }), { width: 144, height: 96 });
  w.pieces = [newPiece({ id: 'a', kind: 'print', cx: 30, cy: 57, w: 16, h: 20 }), newPiece({ id: 'b', kind: 'print', cx: 80, cy: 57, w: 16, h: 20 })];
  return w;
};

test('add, move and remove are applied', () => {
  const r = applyOps(wall(), [
    { op: 'add', kind: 'frame', label: 'Ocean', w: 26, h: 38, cx: 72, cy: 57, frame: { size: [24, 36], color: 'white' } },
    { op: 'move', id: 'a', cx: 20, cy: 60 },
    { op: 'remove', id: 'b' },
  ], {});
  assert.equal(r.applied, 3); assert.equal(r.skipped, 0);
  assert.equal(r.wall.pieces.length, 2);
  assert.equal(r.wall.pieces.find((p) => p.id === 'a').cx, 20);
  const added = r.wall.pieces.find((p) => p.label === 'Ocean');
  assert.equal(added.w, 26); assert.equal(added.frame.color, 'white');
});

test('unknown ids, bad sizes and NaN are skipped', () => {
  const r = applyOps(wall(), [
    { op: 'move', id: 'zzz', cx: 1, cy: 1 },
    { op: 'add', kind: 'print', w: 0, h: 10, cx: 10, cy: 10 },
    { op: 'add', kind: 'print', w: 500, h: 10, cx: 10, cy: 10 },
    { op: 'resize', id: 'a', w: NaN, h: 10 },
    { op: 'explode' },
  ], {});
  assert.equal(r.applied, 0); assert.equal(r.skipped, 5);
  assert.equal(r.wall.pieces.length, 2);
});

test('non-array input applies nothing', () => {
  assert.equal(applyOps(wall(), 'nope', {}).applied, 0);
  assert.equal(applyOps(wall(), null, {}).applied, 0);
});

test('only https links are kept, unknown photos skipped', () => {
  const r = applyOps(wall(), [
    { op: 'add', kind: 'print', w: 10, h: 10, cx: 10, cy: 57, link: 'http://x.test/a' },
    { op: 'add', kind: 'print', w: 10, h: 10, cx: 30, cy: 57, link: 'https://shop.test/b' },
    { op: 'add', kind: 'frame', w: 10, h: 12, cx: 50, cy: 57, photoId: 'missing' },
    { op: 'add', kind: 'frame', w: 10, h: 12, cx: 70, cy: 57, photoId: 'p1', frame: { size: [8, 10] } },
  ], { p1: { id: 'p1' } });
  const links = r.wall.pieces.map((p) => p.link).filter(Boolean);
  assert.deepEqual(links, ['https://shop.test/b']);
  assert.equal(r.skipped, 1);
  assert.equal(r.wall.pieces.at(-1).image.photoId, 'p1');
});

test('the input wall is never changed', () => {
  const w = wall();
  const before = JSON.stringify(w);
  applyOps(w, [{ op: 'move', id: 'a', cx: 1, cy: 1 }, { op: 'remove', id: 'b' }], {});
  assert.equal(JSON.stringify(w), before);
});

test('context is compact JSON with pieces and size', () => {
  const c = wallContext(wall(), [{ id: 'p1', pxW: 4000, pxH: 3000, name: 'beach.jpg' }]);
  assert.equal(c.width, 144);
  assert.equal(c.pieces.length, 2);
  assert.deepEqual(c.photos[0], { id: 'p1', orientation: 'landscape', name: 'beach.jpg' });
  assert.doesNotThrow(() => JSON.stringify(c));
});

test('httpsLink keeps only https web addresses', () => {
  assert.equal(httpsLink('https://shop.example.com/p/1'), 'https://shop.example.com/p/1');
  assert.equal(httpsLink('  https://a.example/x  '), 'https://a.example/x');
  assert.equal(httpsLink('javascript:alert(1)'), '');
  assert.equal(httpsLink('JAVASCRIPT:alert(1)'), '');
  assert.equal(httpsLink('http://a.example'), '');
  assert.equal(httpsLink('https://'), '');
  assert.equal(httpsLink(42), '');
  assert.equal(httpsLink(null), '');
});
