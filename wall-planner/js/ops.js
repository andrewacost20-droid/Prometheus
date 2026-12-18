// Changes Claude proposes, applied safely to a copy of a wall.
import { newPiece, wallSize, FRAME_COLORS } from './model.js';
import { stairGeom } from './stairs.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const okSize = (v) => num(v) && v >= 2 && v <= 120;
const KINDS = ['frame', 'print', 'art', 'object'];

// A link that is safe to put in an <a href>: a full https:// web address, else ''.
export function httpsLink(v) {
  if (typeof v !== 'string') return '';
  const t = v.trim();
  try { const u = new URL(t); return u.protocol === 'https:' && u.hostname ? t : ''; } catch { return ''; }
}

export function wallContext(wall, photos = []) {
  const { width, height } = wallSize(wall);
  const c = {
    name: wall.name, kind: wall.kind, width: +width.toFixed(2), height: +height.toFixed(2), eyeLevel: wall.eyeLevel,
    features: wall.features.map((f) => ({ type: f.type, x: f.x, y: f.y, w: f.w, h: f.h })),
    furniture: wall.furniture.map((f) => ({ label: f.label, centerX: f.x, w: f.w, h: f.h })),
    pieces: wall.pieces.map((p) => ({ id: p.id, kind: p.kind, label: p.label || undefined, w: +p.w.toFixed(2), h: +p.h.toFixed(2), cx: +p.cx.toFixed(2), cy: +p.cy.toFixed(2), photoId: p.image?.photoId })),
    photos: photos.map((p) => ({ id: p.id, orientation: p.pxW >= p.pxH ? 'landscape' : 'portrait', name: p.name })),
  };
  if (wall.kind === 'stairs') {
    const g = stairGeom(wall.stairs);
    c.stairs = { goesUpTo: wall.stairs.dir, steps: wall.stairs.steps, stepLine: g.nosings.map((n) => [+n.x.toFixed(1), n.y]) };
  }
  return c;
}

function sanitizeFrame(f) {
  if (!f || !Array.isArray(f.size) || !f.size.every(okSize)) return null;
  return {
    size: [f.size[0], f.size[1]],
    color: FRAME_COLORS[f.color] ? f.color : 'black',
    border: num(f.border) && f.border >= 0 && f.border <= 6 ? f.border : 1,
    mat: Array.isArray(f.mat) && f.mat.every(okSize) ? [f.mat[0], f.mat[1]] : null,
  };
}

export function applyOps(wall, ops, photosById = {}) {
  const w = structuredClone(wall);
  let applied = 0, skipped = 0;
  if (!Array.isArray(ops)) return { wall: w, applied, skipped };
  const find = (id) => w.pieces.find((p) => p.id === id);
  for (const o of ops) {
    const ok = (() => {
      if (!o || typeof o !== 'object') return false;
      if (o.op === 'add') {
        if (!okSize(o.w) || !okSize(o.h) || !num(o.cx) || !num(o.cy)) return false;
        if (o.photoId != null && !photosById[o.photoId]) return false;
        const frame = sanitizeFrame(o.frame);
        const p = newPiece({
          kind: KINDS.includes(o.kind) ? o.kind : 'print',
          cx: o.cx, cy: o.cy, w: o.w, h: o.h, frame,
          landscape: !!(frame && o.w > o.h && frame.size[0] < frame.size[1]),
          label: typeof o.label === 'string' ? o.label.slice(0, 80) : '',
          link: httpsLink(o.link),
          store: typeof o.store === 'string' ? o.store.slice(0, 60) : '',
          price: typeof o.price === 'string' ? o.price.slice(0, 20) : '',
          image: o.photoId != null ? { photoId: o.photoId, ox: 0, oy: 0, zoom: 1 } : null,
          z: w.pieces.length,
        });
        if (frame) { p.w = o.w; p.h = o.h; }
        w.pieces.push(p);
        return true;
      }
      const p = find(o.id);
      if (!p) return false;
      if (o.op === 'move') { if (!num(o.cx) || !num(o.cy)) return false; p.cx = o.cx; p.cy = o.cy; return true; }
      if (o.op === 'resize') { if (!okSize(o.w) || !okSize(o.h)) return false; p.w = o.w; p.h = o.h; return true; }
      if (o.op === 'remove') { w.pieces = w.pieces.filter((q) => q !== p); return true; }
      return false;
    })();
    ok ? applied++ : skipped++;
  }
  return { wall: w, applied, skipped };
}
