import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stairGeom } from '../js/stairs.js';

const base = { dir: 'right', lowerLen: 36, upperLen: 24, steps: 14, rise: 7.5, run: 10, landings: [], ceilBottom: null, ceilTop: null };

test('width, top level and the step line of a straight run', () => {
  const g = stairGeom(base);
  assert.equal(g.width, 190);
  assert.equal(g.topLevel, 105);
  assert.equal(g.lineY(36), 7.5);
  assert.equal(g.lineY(41), 11.25);
  assert.equal(g.lineY(10), 0);
  assert.equal(g.lineY(185), 105);
});

test('stepBelow finds the step on the downhill side', () => {
  const g = stairGeom(base);
  assert.deepEqual(g.stepBelow(48), { step: 2, nosingX: 46, surfaceY: 15 });
  assert.equal(g.stepBelow(20).step, 0);
  assert.equal(g.stepBelow(20).surfaceY, 0);
});

test('a landing is flat', () => {
  const g = stairGeom({ ...base, landings: [{ afterStep: 7, length: 36 }] });
  assert.equal(g.nosings[7].x, 132);
  assert.equal(g.lineY(110), 52.5);
  assert.equal(g.stepBelow(110).step, 7);
});

test('stairs going up to the left are mirrored', () => {
  const g = stairGeom({ ...base, dir: 'left' });
  assert.equal(g.lineY(190 - 41), 11.25);
  assert.equal(g.stepBelow(190 - 48).step, 2);
  assert.equal(g.stepBelow(190 - 48).nosingX, 190 - 46);
});

test('unmeasured ceiling is drawn 96" above the steps', () => {
  const g = stairGeom(base);
  assert.equal(g.ceilingMeasured, false);
  assert.equal(g.topY(41), 11.25 + 96);
  assert.equal(g.height, 105 + 96);
});

test('measured ceilings: flat over each floor, sloped over the flight', () => {
  const g = stairGeom({ ...base, ceilBottom: 200, ceilTop: 100 });
  assert.equal(g.ceilingMeasured, true);
  assert.equal(g.topY(10), 200);
  assert.equal(g.topY(180), 205);
  assert.equal(g.height, 205);
});

test('outline runs along the floor and up every step', () => {
  const g = stairGeom(base);
  assert.deepEqual(g.outline[0], { x: 0, y: 0 });
  assert.deepEqual(g.outline[1], { x: 36, y: 0 });
  assert.deepEqual(g.outline[2], { x: 36, y: 7.5 });
  assert.deepEqual(g.outline.at(-1), { x: 190, y: 0 });
});
