import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInches, fmtIn, fmtFrac } from '../js/units.js';

test('parseInches reads decimals, fractions and feet', () => {
  assert.equal(parseInches('34'), 34);
  assert.equal(parseInches('34.5'), 34.5);
  assert.equal(parseInches('34 3/8'), 34.375);
  assert.equal(parseInches('34 3/8"'), 34.375);
  assert.equal(parseInches('3/8'), 0.375);
  assert.equal(parseInches("2' 10"), 34);
  assert.equal(parseInches('2ft 10in'), 34);
});

test('parseInches rejects empty, junk, zero and negatives', () => {
  for (const s of ['', 'abc', '-3', '0', '1/0']) assert.equal(parseInches(s), null, s);
});

test('fmtIn shows tenths and drops .0', () => {
  assert.equal(fmtIn(16.5), '16.5"');
  assert.equal(fmtIn(43), '43"');
  assert.equal(fmtIn(43.04), '43"');
});

test('fmtFrac rounds to the nearest eighth with unicode fractions', () => {
  assert.equal(fmtFrac(34.375), '34⅜"');
  assert.equal(fmtFrac(61.25), '61¼"');
  assert.equal(fmtFrac(15.9999), '16"');
  assert.equal(fmtFrac(0.5), '½"');
  assert.equal(fmtFrac(8.06), '8"');
});
