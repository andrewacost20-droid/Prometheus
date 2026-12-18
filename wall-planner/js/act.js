// Editing helpers shared by the toolbars, sheets and Claude: one undo step per edit.
import { S, hooks } from './ctx.js';
import { store, saveWall, pushUndo } from './store.js';
import { wallSize, lineY, rectOf, newPiece, newFurniture, uid } from './model.js';

export const curWall = () => store.walls.get(S.wallId) || null;
export const photosById = () => Object.fromEntries([...store.photos.values()].map((p) => [p.id, p]));

export function edit(fn) {
  const w = curWall();
  if (!w) return null;
  pushUndo(w);
  const r = fn(w);
  saveWall(w);
  hooks.render();
  return r;
}

export const selPieces = (w) => w.pieces.filter((p) => S.sel.has(p.id));
export const selFurniture = (w) => w.furniture.filter((f) => S.sel.has(f.id));

export function furnRect(w, f) {
  const b = lineY(w, f.x);
  return { x0: f.x - f.w / 2, x1: f.x + f.w / 2, y0: b, y1: b + f.h };
}
export const featRect = (f) => ({ x0: f.x, y0: f.y, x1: f.x + f.w, y1: f.y + f.h });

// A free spot for a new piece: centered on the eye line, moving right until it fits.
export function freeSpot(w, pw, ph, nearX) {
  const { width } = wallSize(w);
  const eye = w.eyeLevel ?? 57;
  const tryAt = (cx) => {
    const cy = lineY(w, cx) + eye;
    const r = { x0: cx - pw / 2 - 1, x1: cx + pw / 2 + 1, y0: cy - ph / 2 - 1, y1: cy + ph / 2 + 1 };
    const hit = w.pieces.some((p) => { const q = rectOf(p); return q.x0 < r.x1 && q.x1 > r.x0 && q.y0 < r.y1 && q.y1 > r.y0; });
    return hit ? null : { cx, cy };
  };
  const start = nearX ?? width / 2;
  for (let i = 0; i < 40; i++) {
    for (const s of i ? [1, -1] : [1]) {
      const cx = start + s * i * (pw / 2 + 2);
      if (cx - pw / 2 < 0 || cx + pw / 2 > width) continue;
      const got = tryAt(cx);
      if (got) return got;
    }
  }
  return { cx: start, cy: lineY(w, start) + eye };
}

export function addPiece(props) {
  return edit((w) => {
    const p = newPiece(props);
    if (props.cx == null) Object.assign(p, freeSpot(w, p.w, p.h, S.viewCx));
    p.z = Math.max(0, ...w.pieces.map((q) => q.z || 0)) + 1;
    w.pieces.push(p);
    S.sel = new Set([p.id]);
    return p;
  });
}

export function addFurniture(type) {
  return edit((w) => {
    const { width } = wallSize(w);
    const f = newFurniture(type, Math.min(width - 10, Math.max(10, S.viewCx ?? width / 2)));
    w.furniture.push(f);
    S.sel = new Set([f.id]);
    return f;
  });
}

export function duplicateSel() {
  edit((w) => {
    const ids = new Set();
    for (const p of selPieces(w)) { const q = { ...structuredClone(p), id: uid(), cx: p.cx + 3, cy: p.cy - 3, z: (p.z || 0) + 1 }; w.pieces.push(q); ids.add(q.id); }
    for (const f of selFurniture(w)) { const q = { ...f, id: uid(), x: f.x + f.w / 2 + 6 }; w.furniture.push(q); ids.add(q.id); }
    S.sel = ids;
  });
}

export function deleteSel() {
  if (!S.sel.size) return;
  edit((w) => {
    w.pieces = w.pieces.filter((p) => !S.sel.has(p.id));
    w.furniture = w.furniture.filter((f) => !S.sel.has(f.id));
    S.sel = new Set();
  });
}

// Resize a piece to an outer size (inches), keeping its center. Frames keep their border and mat width.
export function sizePiece(pc, nw, nh) {
  const r8 = (v) => Math.round(v * 8) / 8;
  nw = Math.max(2, Math.min(120, nw)); nh = Math.max(2, Math.min(120, nh));
  if (pc.frame) {
    const b = pc.frame.border ?? 1, os = pc.frame.size, om = pc.frame.mat;
    const iw = r8(Math.max(2, nw - 2 * b)), ih = r8(Math.max(2, nh - 2 * b));
    pc.landscape = iw > ih;
    pc.frame.size = [Math.min(iw, ih), Math.max(iw, ih)];
    if (om) {
      const m = [pc.frame.size[0] - (os[0] - om[0]), pc.frame.size[1] - (os[1] - om[1])];
      pc.frame.mat = m[0] >= 2 && m[1] >= 2 ? m : null;
    }
    nw = iw + 2 * b; nh = ih + 2 * b;
  } else { nw = r8(nw); nh = r8(nh); }
  pc.w = nw; pc.h = nh;
  if (pc.hanger) pc.hanger = { ...pc.hanger, count: nw >= 24 ? 2 : 1, spacing: nw >= 24 ? Math.round(nw * 4) / 8 : 0 };
  return pc;
}
