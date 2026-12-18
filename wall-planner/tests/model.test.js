import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outerSize, openingSize, defaultHanger, newWall, newPiece, wallSize, lineY, rectOf } from '../js/model.js';
import { printPpi, ppiRating } from '../js/print.js';
import { parseListingSize } from '../js/listing.js';

test('frame outer size adds the border, landscape swaps', () => {
  assert.deepEqual(outerSize({ size: [16, 20], border: 1 }, false), { w: 18, h: 22 });
  assert.deepEqual(outerSize({ size: [16, 20], border: 1 }, true), { w: 22, h: 18 });
});

test('mat sets the opening', () => {
  assert.deepEqual(openingSize({ size: [16, 20], border: 1, mat: [11, 14] }, false), { w: 11, h: 14 });
  assert.deepEqual(openingSize({ size: [16, 20], border: 1, mat: null }, true), { w: 20, h: 16 });
});

test('hanger default: two hooks from 24" wide', () => {
  assert.equal(defaultHanger(30).count, 2);
  assert.equal(defaultHanger(20).count, 1);
  assert.equal(defaultHanger(20).drop, 1);
});

test('walls know their size and step line', () => {
  const flat = newWall({ kind: 'flat', name: 'Couch wall', room: 'Living room' });
  flat.width = 144; flat.height = 96;
  assert.deepEqual(wallSize(flat), { width: 144, height: 96 });
  assert.equal(lineY(flat, 50), 0);
  assert.equal(flat.eyeLevel, 57);
  const st = newWall({ kind: 'stairs', name: 'Stairs', room: 'Hall' });
  st.stairs = { dir: 'right', lowerLen: 36, upperLen: 24, steps: 14, rise: 7.5, run: 10, landings: [], ceilBottom: null, ceilTop: null };
  assert.deepEqual(wallSize(st), { width: 190, height: 201 });
  assert.equal(lineY(st, 41), 11.25);
});

test('a new frame piece takes its outer size and a hanger', () => {
  const p = newPiece({ kind: 'frame', frame: { size: [24, 36], color: 'black', border: 1, mat: null }, cx: 50, cy: 57 });
  assert.equal(p.w, 26); assert.equal(p.h, 38);
  assert.equal(p.hanger.count, 2);
  assert.deepEqual(rectOf(p), { x0: 37, y0: 38, x1: 63, y1: 76 });
});

test('print sharpness', () => {
  assert.equal(printPpi({ pxW: 4032, pxH: 3024 }, { w: 16, h: 12 }), 252);
  assert.equal(ppiRating(252), 'good');
  assert.equal(ppiRating(120), 'soft');
  assert.equal(ppiRating(80), 'poor');
});

test('listing sizes from specs and titles', () => {
  assert.deepEqual(parseListingSize('Framed print', ['color: Multicolor', 'size: 24" x 36"']), { w: 24, h: 36 });
  assert.deepEqual(parseListingSize('Abstract Wall Art - 36 × 24 Framed Print'), { w: 36, h: 24 });
  assert.deepEqual(parseListingSize('Poster 24x36'), { w: 24, h: 36 });
  assert.deepEqual(parseListingSize('Canvas 24 X 36 in'), { w: 24, h: 36 });
  assert.deepEqual(parseListingSize('Print 24 by 36 inches'), { w: 24, h: 36 });
  assert.deepEqual(parseListingSize('Poster 60x90cm'), { w: 23.62, h: 35.43 });
  assert.deepEqual(parseListingSize('Set of 3 8x10', ['size: 24" x 36"']), { w: 24, h: 36 });
  assert.equal(parseListingSize('Mini 1x1 sticker'), null);
  assert.equal(parseListingSize('Wall art, no size'), null);
});
