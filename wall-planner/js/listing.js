// Read a print's size out of a store listing's specs or title.
const NUM = '(\\d+(?:\\.\\d+)?)';
const RE = new RegExp(`${NUM}\\s*(?:"|''|in(?:ch(?:es)?)?\\.?)?\\s*(?:x|×|by)\\s*${NUM}\\s*(cm|"|in(?:ch(?:es)?)?)?`, 'i');

function fromText(text) {
  const m = String(text || '').match(RE);
  if (!m) return null;
  let w = parseFloat(m[1]), h = parseFloat(m[2]);
  if (m[3] && m[3].toLowerCase() === 'cm') {
    w = Math.round((w / 2.54) * 100) / 100;
    h = Math.round((h / 2.54) * 100) / 100;
  }
  if (Math.min(w, h) < 2 || Math.max(w, h) > 120) return null;
  return { w, h };
}

export function parseListingSize(title, specs = []) {
  for (const s of specs || []) {
    if (/size|dimension/i.test(s)) { const r = fromText(s); if (r) return r; }
  }
  return fromText(title);
}
