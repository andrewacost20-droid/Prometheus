// Inch parsing and formatting. All lengths in the app are inches.

const FRAC = { 1: '⅛', 2: '¼', 3: '⅜', 4: '½', 5: '⅝', 6: '¾', 7: '⅞' };

function parsePart(s) {
  s = s.trim();
  if (!s) return 0;
  let m = s.match(/^(\d+(?:\.\d+)?)?\s*(?:(\d+)\s*\/\s*(\d+))?$/);
  if (!m || (!m[1] && !m[2])) return NaN;
  const whole = m[1] ? parseFloat(m[1]) : 0;
  if (m[2]) {
    const d = parseInt(m[3], 10);
    if (!d) return NaN;
    return whole + parseInt(m[2], 10) / d;
  }
  return whole;
}

// "34", "34.5", "34 3/8", '34 3/8"', "3/8", "2' 10", "2ft 10in" -> inches, or null.
export function parseInches(text) {
  if (text == null) return null;
  let s = String(text).trim().toLowerCase().replace(/[”″]/g, '"').replace(/[’′]/g, "'");
  if (!s || s.startsWith('-')) return null;
  let feet = 0;
  const fm = s.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*(.*)$/);
  if (fm) { feet = parseFloat(fm[1]); s = fm[2]; }
  s = s.replace(/\s*(?:"|in|inch|inches)\s*$/, '');
  const inches = parsePart(s);
  const v = feet * 12 + inches;
  return Number.isFinite(v) && v > 0 ? v : null;
}

// Editor display: tenths, trailing .0 dropped. 16.5 -> 16.5"  43.04 -> 43"
export function fmtIn(x) {
  const r = Math.round(x * 10) / 10;
  return `${Number.isInteger(r) ? r : r.toFixed(1)}"`;
}

export const round8 = (x) => Math.round(x * 8) / 8;

// Tape-measure display: nearest 1/8" with unicode fractions. 34.375 -> 34⅜"
export function fmtFrac(x) {
  const eighths = Math.round(x * 8);
  const sign = eighths < 0 ? '-' : '';
  const a = Math.abs(eighths);
  const whole = Math.floor(a / 8);
  const f = a % 8;
  const g = f ? FRAC[f] : '';
  return `${sign}${whole || !g ? whole : ''}${g}"`;
}
