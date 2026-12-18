// The wall canvas: drawing, selecting, dragging with snapping, resizing, pan and zoom.
// The same gestures run in the flat view and the room view; only the point mapping differs.
import { S, hooks } from './ctx.js';
import { store, saveWall, pushUndo, applyDeferred, undo, redo } from './store.js';
import { drawWall, overlaySVG, wallShape } from './draw.js';
import { lineY, rectOf, FRAME_SIZES } from './model.js';
import { snapMove } from './snap.js';
import { fmtIn } from './units.js';
import { photoUrl } from './images.js';
import { curWall, furnRect, featRect, deleteSel, sizePiece } from './act.js';

const views = new Map();           // wallId -> viewBox {x, y, w, h, W, H}
const pointers = new Map();
let g = null;                       // the gesture in progress
export const cv = { root: null, svg: null, live: null, mode: 'flat', map: null };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const union = (a, b) => (a ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) } : { ...b });

// ---- flat view mapping (viewBox in inches, y flipped) ----
function vbScale(vb, rect) { return Math.min(rect.width / vb.w, rect.height / vb.h); }
function clientToVb(vb, x, y) {
  const r = cv.svg.getBoundingClientRect(), s = vbScale(vb, r);
  return { x: vb.x + (x - r.left - (r.width - vb.w * s) / 2) / s, y: vb.y + (y - r.top - (r.height - vb.h * s) / 2) / s };
}
const flatMap = {
  toWall(x, y) { const vb = curView(); const p = clientToVb(vb, x, y); return { x: p.x, y: vb.H - p.y }; },
  toClient(x, y) {
    const vb = curView(), r = cv.svg.getBoundingClientRect(), s = vbScale(vb, r);
    return { x: r.left + (r.width - vb.w * s) / 2 + (x - vb.x) * s, y: r.top + (r.height - vb.h * s) / 2 + (vb.H - y - vb.y) * s };
  },
  pxPerIn() { const vb = curView(); return vbScale(vb, cv.svg.getBoundingClientRect()) || 1; },
};

function fitView(w) {
  const { W, H } = wallShape(w);
  const r = cv.svg?.getBoundingClientRect();
  const pad = Math.max(W, H) * 0.06 + 6;
  let vb = { x: -pad, y: -pad, w: W + 2 * pad, h: H + 2 * pad, W, H };
  if (r && r.width && r.height) {
    const ar = r.width / r.height;
    if (vb.w / vb.h < ar) { const nw = vb.h * ar; vb.x -= (nw - vb.w) / 2; vb.w = nw; } else { const nh = vb.w / ar; vb.y -= (nh - vb.h) / 2; vb.h = nh; }
  }
  views.set(w.id, vb);
  return vb;
}
export function curView() {
  const w = curWall();
  if (!w) return { x: 0, y: 0, w: 100, h: 100, W: 100, H: 100 };
  const v = views.get(w.id), { W, H } = wallShape(w);
  return v && Math.abs(v.W - W) < 1e-6 && Math.abs(v.H - H) < 1e-6 ? v : fitView(w);
}
export function resetView() { const w = curWall(); if (w) { views.delete(w.id); hooks.render(); } }

// ---- mounting ----
export function bindCanvas(root, svg, live, mode, map) {
  Object.assign(cv, { root, svg, live, mode, map });
  if (svg.dataset.bound) return;
  svg.dataset.bound = '1';
  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerup', onUp);
  svg.addEventListener('pointercancel', onUp);
  svg.addEventListener('lostpointercapture', (e) => { if (pointers.has(e.pointerId)) onUp(e); });
  svg.addEventListener('wheel', onWheel, { passive: false });
}

export function mountFlat(container) {
  let root = container.querySelector('.canvas.flat');
  if (!root) {
    container.innerHTML = '';
    root = document.createElement('div');
    root.className = 'canvas flat';
    root.innerHTML = '<svg class="cv" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Wall drawing"></svg><div class="live" hidden></div>';
    container.append(root);
  }
  bindCanvas(root, root.querySelector('svg'), root.querySelector('.live'), 'flat', flatMap);
}

function drawOpts(w) {
  return { photos: store.photos, photoUrl, sel: S.sel, mode: cv.mode, scale: cv.map.pxPerIn(), guides: S.guides, idp: cv.mode[0], bg: cv.mode === 'flat' ? hooks.flatBg?.(w) : '', box: g?.type === 'box' ? g.box : null };
}

export function renderCanvas() {
  const w = curWall();
  if (!w || !cv.svg) return;
  if (cv.mode === 'flat') {
    const vb = curView();
    cv.svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    S.viewCx = clamp(vb.x + vb.w / 2, 0, vb.W);
  }
  cv.svg.innerHTML = drawWall(w, drawOpts(w)).svg;
  updateLive(w);
}
function renderOverlay(w) {
  const ov = cv.svg.querySelector('g.ov');
  if (ov) ov.innerHTML = overlaySVG(w, drawOpts(w));
  updateLive(w);
}

// ---- live measurement label ----
function liveText(w) {
  const pcs = w.pieces.filter((p) => S.sel.has(p.id)), fus = w.furniture.filter((f) => S.sel.has(f.id));
  if (!pcs.length && !fus.length) return null;
  const { W } = wallShape(w);
  if (g?.type === 'resize' && pcs[0]) return { r: rectOf(pcs[0]), text: `${fmtIn(pcs[0].w)} × ${fmtIn(pcs[0].h)}${g.label ? ' · ' + g.label : ''}` };
  let r = null;
  for (const p of pcs) r = union(r, rectOf(p));
  if (!r) {
    for (const f of fus) r = union(r, furnRect(w, f));
    const side = r.x0 <= W - r.x1 ? ['left', r.x0] : ['right', W - r.x1];
    return { r, text: `${fmtIn(r.x1 - r.x0)} wide · ${fmtIn(Math.max(0, side[1]))} from ${side[0]} corner` };
  }
  const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
  if (w.kind === 'stairs') return { r, text: `${fmtIn(cy - lineY(w, cx))} above the steps` };
  const side = r.x0 <= W - r.x1 ? ['left', r.x0] : ['right', W - r.x1];
  return { r, text: `${fmtIn(cy)} center · ${fmtIn(side[1])} from ${side[0]} corner` };
}
function updateLive(w) {
  const L = cv.live;
  if (!L) return;
  const t = liveText(w);
  if (!t) { L.hidden = true; return; }
  L.textContent = t.text;
  L.hidden = false;
  const c = cv.map.toClient((t.r.x0 + t.r.x1) / 2, t.r.y1), box = cv.root.getBoundingClientRect();
  const lw = L.offsetWidth, lh = L.offsetHeight;
  let x = c.x - box.left - lw / 2, y = c.y - box.top - lh - 12;
  if (y < 4) { const b = cv.map.toClient((t.r.x0 + t.r.x1) / 2, t.r.y0); y = Math.min(box.height - lh - 4, b.y - box.top + 12); }
  L.style.transform = `translate(${clamp(x, 4, box.width - lw - 4)}px, ${clamp(y, 4, box.height - lh - 4)}px)`;
}

// ---- gestures ----
function snapshot(w) {
  const pieces = {}, furn = {};
  for (const p of w.pieces) if (S.sel.has(p.id)) pieces[p.id] = { cx: p.cx, cy: p.cy };
  for (const f of w.furniture) if (S.sel.has(f.id)) furn[f.id] = { x: f.x };
  return { pieces, furn };
}

function onDown(e) {
  if (e.button > 0) return;
  cv.svg.setPointerCapture?.(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) { startPinch(); return; }
  if (pointers.size > 2) return;
  const w = curWall();
  if (!w) return;
  e.preventDefault();
  const p = cv.map.toWall(e.clientX, e.clientY);
  const base = { start: p, c0: { x: e.clientX, y: e.clientY }, before: JSON.stringify(w), moved: false };
  const handle = e.target.closest?.('[data-handle]')?.dataset.handle;
  const pc = S.sel.size === 1 && w.pieces.find((q) => S.sel.has(q.id));
  if (handle && pc) {
    g = { ...base, type: 'resize', handle, id: pc.id, orig: structuredClone(pc) };
    S.dragging = true;
    return;
  }
  const id = e.target.closest?.('.pc,.fu')?.dataset.id;
  if (id) {
    const toggle = S.multi || e.shiftKey || e.metaKey || e.ctrlKey;
    let narrow = null, drop = null;
    // On a piece that's already selected, wait: a drag moves the whole group, a tap without moving
    // drops it from the selection (select-several) or selects just it.
    if (S.sel.has(id)) { if (toggle) drop = id; else narrow = id; }
    else if (toggle) S.sel.add(id);
    else S.sel = new Set([id]);
    g = { ...base, type: 'move', narrow, drop, orig: snapshot(w) };
    S.dragging = true;
    hooks.render();
    return;
  }
  if (S.multi || e.shiftKey) g = { ...base, type: 'box', box: { x0: p.x, y0: p.y, x1: p.x, y1: p.y }, add: e.shiftKey };
  else g = { ...base, type: 'pan', vb: { ...curView() } };
}

function onMove(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (g?.type === 'pinch') { doPinch(); return; }
  if (!g) return;
  const w = curWall();
  if (!w) return;
  if (!g.moved && Math.hypot(e.clientX - g.c0.x, e.clientY - g.c0.y) < 5) return;
  g.moved = true;
  if (g.type === 'pan') {
    if (cv.mode !== 'flat') return;
    const s = vbScale(g.vb, cv.svg.getBoundingClientRect());
    views.set(w.id, { ...g.vb, x: g.vb.x - (e.clientX - g.c0.x) / s, y: g.vb.y - (e.clientY - g.c0.y) / s });
    cv.svg.setAttribute('viewBox', `${views.get(w.id).x} ${views.get(w.id).y} ${g.vb.w} ${g.vb.h}`);
    updateLive(w);
    return;
  }
  const p = cv.map.toWall(e.clientX, e.clientY);
  if (g.type === 'move') moveBy(w, p.x - g.start.x, p.y - g.start.y, e.altKey);
  else if (g.type === 'resize') resizeTo(w, p, e.altKey);
  else if (g.type === 'box') { g.box.x1 = p.x; g.box.y1 = p.y; renderOverlay(w); }
}

function setT(id, dx, dy) {
  const el = cv.svg.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (el) el.setAttribute('transform', `translate(${dx} ${-dy})`);
}

function moveBy(w, dx, dy, noSnap) {
  const { pieces: op, furn: of } = g.orig;
  const pcs = w.pieces.filter((p) => op[p.id]), fus = w.furniture.filter((f) => of[f.id]);
  const { W } = wallShape(w);
  const tol = 10 / cv.map.pxPerIn();
  S.guides = [];
  let r = null;
  for (const p of pcs) r = union(r, { x0: op[p.id].cx - p.w / 2 + dx, x1: op[p.id].cx + p.w / 2 + dx, y0: op[p.id].cy - p.h / 2 + dy, y1: op[p.id].cy + p.h / 2 + dy });
  if (S.snap && !noSnap) {
    const restP = w.pieces.filter((p) => !op[p.id]), restF = w.furniture.filter((f) => !of[f.id]);
    if (r) {
      const others = [...restP.map(rectOf), ...w.features.map(featRect), ...restF.map((f) => furnRect(w, f))];
      const xs = [W / 2, ...restF.map((f) => f.x), ...w.features.map((f) => f.x + f.w / 2)];
      const eye = w.eyeLevel ?? 57;
      const sn = snapMove(r, others, { xs, eyeY: (cx) => lineY(w, cx) + eye, tol });
      dx += sn.dx; dy += sn.dy;
      const mx = (r.x0 + r.x1) / 2 + sn.dx, my = (r.y0 + r.y1) / 2 + sn.dy;
      S.guides = sn.guides.map((gd) => (gd.kind === 'gap' ? (gd.axis === 'x' ? { ...gd, y: my } : { ...gd, x: mx }) : gd));
    } else if (fus.length) {
      let fr = null;
      for (const f of fus) fr = union(fr, { x0: of[f.id].x - f.w / 2 + dx, x1: of[f.id].x + f.w / 2 + dx, y0: 0, y1: 1 });
      const c = (fr.x0 + fr.x1) / 2;
      const targets = [W / 2, ...restP.map((p) => p.cx), ...restF.map((f) => f.x)];
      const best = targets.map((t) => t - c).filter((d) => Math.abs(d) <= tol).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
      if (best != null) { dx += best; S.guides = [{ axis: 'x', at: c + best, kind: 'center' }]; }
    }
  }
  for (const p of pcs) { p.cx = op[p.id].cx + dx; p.cy = op[p.id].cy + dy; setT(p.id, dx, dy); }
  for (const f of fus) {
    f.x = clamp(of[f.id].x + dx, 0, W);
    setT(f.id, f.x - of[f.id].x, lineY(w, f.x) - lineY(w, of[f.id].x));
  }
  renderOverlay(w);
}

function resizeTo(w, p, noSnap) {
  const pc = w.pieces.find((q) => q.id === g.id), o = g.orig;
  if (!pc) return;
  const r0 = rectOf(o);
  const west = g.handle.includes('w'), north = g.handle.includes('n');
  const fx = west ? r0.x1 : r0.x0, fy = north ? r0.y0 : r0.y1;
  let nw = Math.abs(p.x - fx), nh = Math.abs(p.y - fy);
  if (S.lockAspect) { const k = Math.max(nw / o.w, nh / o.h); nw = o.w * k; nh = o.h * k; }
  nw = clamp(nw, 2, 120); nh = clamp(nh, 2, 120);
  g.label = '';
  if (pc.frame && S.snap && !noSnap) {
    const b = pc.frame.border ?? 1, tol = 10 / cv.map.pxPerIn();
    for (const [a, c] of FRAME_SIZES) for (const [iw, ih] of [[a, c], [c, a]]) {
      if (Math.abs(iw + 2 * b - nw) < tol && Math.abs(ih + 2 * b - nh) < tol) { nw = iw + 2 * b; nh = ih + 2 * b; g.label = `${a}×${c} frame`; }
    }
  }
  pc.frame = o.frame && structuredClone(o.frame);
  sizePiece(pc, nw, nh);
  nw = pc.w; nh = pc.h;
  pc.cx = fx + (west ? -1 : 1) * nw / 2;
  pc.cy = fy + (north ? 1 : -1) * nh / 2;
  renderCanvas();
}

function onUp(e) {
  pointers.delete(e.pointerId);
  if (g?.type === 'pinch') { if (pointers.size === 0) g = null; return; }
  if (!g) return;
  const w = curWall(), gg = g;
  g = null; S.dragging = false; S.guides = [];
  if (gg.type === 'pan') { if (!gg.moved) S.sel = new Set(); }
  else if (gg.type === 'box') {
    if (w && gg.moved) {
      const b = { x0: Math.min(gg.box.x0, gg.box.x1), x1: Math.max(gg.box.x0, gg.box.x1), y0: Math.min(gg.box.y0, gg.box.y1), y1: Math.max(gg.box.y0, gg.box.y1) };
      const hit = (r) => r.x0 < b.x1 && r.x1 > b.x0 && r.y0 < b.y1 && r.y1 > b.y0;
      const ids = [...w.pieces.filter((p) => hit(rectOf(p))).map((p) => p.id), ...w.furniture.filter((f) => hit(furnRect(w, f))).map((f) => f.id)];
      S.sel = new Set(gg.add ? [...S.sel, ...ids] : ids);
    } else if (!gg.moved && !gg.add) S.sel = new Set();
  } else if (gg.moved && w) {
    pushUndo(JSON.parse(gg.before));
    saveWall(w);
  } else if (gg.narrow) S.sel = new Set([gg.narrow]);
  else if (gg.drop) S.sel.delete(gg.drop);
  hooks.render();
  applyDeferred();
}

// Two fingers: zoom and pan (flat view). A move already started is undone.
function startPinch() {
  if (g && (g.type === 'move' || g.type === 'resize') && g.moved) {
    const w0 = JSON.parse(g.before);
    store.walls.set(w0.id, w0);
  }
  S.dragging = false; S.guides = [];
  if (cv.mode !== 'flat') { g = { type: 'pinch', idle: true }; hooks.render(); return; }
  const [a, b] = [...pointers.values()];
  const vb = { ...curView() };
  g = { type: 'pinch', vb, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, p0: clientToVb(vb, (a.x + b.x) / 2, (a.y + b.y) / 2) };
  hooks.render();
}
function zoomTo(vb0, k, anchorSvg, clientX, clientY) {
  const w = curWall();
  const big = Math.max(vb0.W, vb0.H) * 4;
  k = clamp(k, 12 / vb0.w, big / vb0.w);
  const nv = { ...vb0, w: vb0.w * k, h: vb0.h * k };
  const r = cv.svg.getBoundingClientRect(), s = vbScale(nv, r);
  nv.x = anchorSvg.x - (clientX - r.left - (r.width - nv.w * s) / 2) / s;
  nv.y = anchorSvg.y - (clientY - r.top - (r.height - nv.h * s) / 2) / s;
  views.set(w.id, nv);
}
function doPinch() {
  if (g.idle || pointers.size < 2) return;
  const [a, b] = [...pointers.values()];
  const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  zoomTo(g.vb, g.d0 / d, g.p0, (a.x + b.x) / 2, (a.y + b.y) / 2);
  renderCanvas();
}
function onWheel(e) {
  if (cv.mode !== 'flat' || !curWall()) return;
  e.preventDefault();
  const vb = { ...curView() };
  if (e.ctrlKey || e.deltaMode === 1) {
    zoomTo(vb, Math.exp((e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) * 0.002), clientToVb(vb, e.clientX, e.clientY), e.clientX, e.clientY);
  } else {
    const s = vbScale(vb, cv.svg.getBoundingClientRect());
    views.set(curWall().id, { ...vb, x: vb.x + e.deltaX / s, y: vb.y + e.deltaY / s });
  }
  renderCanvas();
}
export function zoomBy(k) {
  const w = curWall();
  if (!w || cv.mode !== 'flat') return;
  const vb = { ...curView() }, r = cv.svg.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  zoomTo(vb, k, clientToVb(vb, cx, cy), cx, cy);
  renderCanvas();
}

// ---- keyboard ----
let lastNudge = 0;
export function nudge(dx, dy) {
  const w = curWall();
  if (!w || !S.sel.size) return;
  if (Date.now() - lastNudge > 1200) pushUndo(w);
  lastNudge = Date.now();
  const { W } = wallShape(w);
  for (const p of w.pieces) if (S.sel.has(p.id)) { p.cx += dx; p.cy += dy; }
  for (const f of w.furniture) if (S.sel.has(f.id)) f.x = clamp(f.x + dx, 0, W);
  saveWall(w);
  hooks.render();
}
export function doUndo(again) {
  const w = curWall();
  if (!w) return;
  const r = again ? redo(w) : undo(w);
  if (!r) return;
  const ids = new Set([...r.pieces.map((p) => p.id), ...r.furniture.map((f) => f.id)]);
  S.sel = new Set([...S.sel].filter((id) => ids.has(id)));
  hooks.render();
}
export function onKey(e) {
  const t = e.target;
  if (t && (t.closest?.('input,textarea,select,[contenteditable]'))) return;
  if (!S.wallId || document.getElementById('sheet-root')?.classList.contains('on')) return;
  const k = e.key, mod = e.metaKey || e.ctrlKey;
  if (mod && (k === 'z' || k === 'Z')) { e.preventDefault(); doUndo(e.shiftKey); return; }
  if (mod && (k === 'y' || k === 'Y')) { e.preventDefault(); doUndo(true); return; }
  if (k === 'Escape') { S.sel = new Set(); hooks.render(); return; }
  if (!S.sel.size) return;
  const st = e.shiftKey ? 1 : 0.125;
  const mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, st], ArrowDown: [0, -st] }[k];
  if (mv) { e.preventDefault(); nudge(...mv); return; }
  if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSel(); }
}
