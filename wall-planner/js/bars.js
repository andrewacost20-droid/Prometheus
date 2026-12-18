// The context bar under the wall: what you can do with nothing, one thing, or several things selected.
import { S, hooks } from './ctx.js';
import { h, btn, openSheet, field } from './ui.js';
import { curWall, edit, selPieces, selFurniture, addPiece, addFurniture, duplicateSel, deleteSel, sizePiece, furnRect } from './act.js';
import { FRAME_SIZES, FRAME_COLORS, FURNITURE, rectOf, lineY, outerSize } from './model.js';
import { align, distribute, setGap, followStairs } from './arrange.js';
import { parseInches, fmtIn } from './units.js';
import { nudge } from './editor.js';

const sizeInput = (value, onSet, aria) => {
  const inp = h('input', { class: 'num', inputmode: 'decimal', value: fmtIn(value), 'aria-label': aria, enterkeyhint: 'done' });
  const commit = () => { const v = parseInches(inp.value); if (v == null || v < 2 || v > 120) { inp.value = fmtIn(value); hooks.toast('Enter a size between 2" and 120"'); return; } if (Math.abs(v - value) > 1e-6) onSet(v); };
  inp.addEventListener('change', commit);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  return inp;
};
const sep = () => h('span', { class: 'sep', 'aria-hidden': 'true' });
const multiToggle = () => btn('select', 'Select several', () => { S.multi = !S.multi; hooks.render(); }, { class: S.multi ? 'on' : '', attrs: { 'aria-pressed': String(S.multi) } });

export function renderBar(el) {
  const w = curWall();
  el.innerHTML = '';
  if (!w) return;
  const pcs = selPieces(w), fus = selFurniture(w), n = pcs.length + fus.length;
  const row = h('div', { class: 'bar-row' });
  if (n === 0) noneBar(row, w);
  else if (n === 1 && pcs[0]) pieceBar(row, w, pcs[0]);
  else if (n === 1) furnBar(row, w, fus[0]);
  else multiBar(row, w, pcs, fus);
  el.append(row);
}

function noneBar(row, w) {
  row.append(
    btn('frame', 'Frame', () => framePicker()),
    btn('photo', 'Photos', () => hooks.openLibrary?.()),
    btn('art', 'Print', () => printPicker()),
    btn('sofa', 'Furniture', () => furniturePicker()),
    btn('paste', 'Paste', () => hooks.openPaste?.()),
    btn('shop', 'Shop', () => hooks.openShop?.()),
    sep(),
    multiToggle(),
  );
  if (hooks.claudeReady?.()) row.prepend(btn('spark', 'Ask Claude', () => hooks.openClaude?.(), { class: 'accent' }));
}

function pieceBar(row, w, p) {
  const setWH = (nw, nh) => edit((ww) => { const q = ww.pieces.find((x) => x.id === p.id); if (q) sizePiece(q, nw, nh); });
  const ratio = p.w / p.h;
  row.append(
    h('div', { class: 'wh' },
      h('label', {}, h('span', {}, 'W'), sizeInput(p.w, (v) => setWH(v, S.lockAspect ? v / ratio : p.h), 'Width in inches')),
      btn(S.lockAspect ? 'lock' : 'unlock', '', () => { S.lockAspect = !S.lockAspect; hooks.render(); }, { aria: S.lockAspect ? 'Keep proportions: on' : 'Keep proportions: off', hideLabel: true, class: 'sm' }),
      h('label', {}, h('span', {}, 'H'), sizeInput(p.h, (v) => setWH(S.lockAspect ? v * ratio : p.w, v), 'Height in inches'))),
    btn('details', 'Details', () => hooks.openDetails?.(p.id)),
    btn('flip', 'Turn', () => edit((ww) => {
      const q = ww.pieces.find((x) => x.id === p.id);
      if (!q) return;
      if (q.frame) { q.landscape = !q.landscape; Object.assign(q, outerSize(q.frame, q.landscape)); } else [q.w, q.h] = [q.h, q.w];
      if (q.image) q.image = { ...q.image, ox: 0, oy: 0 };
    }), { aria: 'Turn sideways' }),
    btn('backz', 'Back', () => edit((ww) => { const q = ww.pieces.find((x) => x.id === p.id); q.z = Math.min(...ww.pieces.map((x) => x.z || 0)) - 1; }), { aria: 'Send backward' }),
    btn('front', 'Front', () => edit((ww) => { const q = ww.pieces.find((x) => x.id === p.id); q.z = Math.max(...ww.pieces.map((x) => x.z || 0)) + 1; }), { aria: 'Bring forward' }),
    btn('dup', 'Copy', duplicateSel, { aria: 'Duplicate' }),
    btn('trash', 'Delete', deleteSel, { class: 'danger' }),
    sep(), ...nudgePad(true), sep(), multiToggle(),
  );
}

function furnBar(row, w, f) {
  row.append(
    h('span', { class: 'chip' }, f.label),
    h('label', { class: 'wh one' }, h('span', {}, 'W'), sizeInput(f.w, (v) => edit((ww) => { const q = ww.furniture.find((x) => x.id === f.id); if (q) q.w = v; }), 'Width in inches')),
    h('label', { class: 'wh one' }, h('span', {}, 'H'), sizeInput(f.h, (v) => edit((ww) => { const q = ww.furniture.find((x) => x.id === f.id); if (q) q.h = v; }), 'Height in inches')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.inPhoto, onchange: (e) => edit((ww) => { const q = ww.furniture.find((x) => x.id === f.id); if (q) q.inPhoto = e.target.checked; }) }), h('span', {}, 'Already in my photo')),
    btn('dup', 'Copy', duplicateSel, { aria: 'Duplicate' }),
    btn('trash', 'Delete', deleteSel, { class: 'danger' }),
    sep(), ...nudgePad(false), sep(), multiToggle(),
  );
}

function nudgePad(vertical) {
  const st = () => (S.fine ? 0.125 : 0.5);
  const out = [btn('arrows', '', () => nudge(-st(), 0), { aria: 'Nudge left', hideLabel: true, class: 'sm rot180' }), btn('arrows', '', () => nudge(st(), 0), { aria: 'Nudge right', hideLabel: true, class: 'sm' })];
  if (vertical) out.push(btn('arrows', '', () => nudge(0, st()), { aria: 'Nudge up', hideLabel: true, class: 'sm rot270' }), btn('arrows', '', () => nudge(0, -st()), { aria: 'Nudge down', hideLabel: true, class: 'sm rot90' }));
  out.push(h('button', { type: 'button', class: `ib txt ${S.fine ? 'on' : ''}`, 'aria-pressed': String(S.fine), onclick: () => { S.fine = !S.fine; hooks.render(); } }, S.fine ? '⅛"' : '½"'));
  return out;
}

function applyRects(ww, ids, rects) {
  ids.forEach((id, i) => { const q = ww.pieces.find((x) => x.id === id); if (q) { q.cx = (rects[i].x0 + rects[i].x1) / 2; q.cy = (rects[i].y0 + rects[i].y1) / 2; } });
}
function groupOp(fn) {
  edit((ww) => {
    const pcs = ww.pieces.filter((p) => S.sel.has(p.id));
    applyRects(ww, pcs.map((p) => p.id), fn(pcs.map(rectOf), ww));
  });
}

function multiBar(row, w, pcs, fus) {
  const n = pcs.length + fus.length;
  const r = pcs.map(rectOf);
  const spreadX = r.length ? Math.max(...r.map((q) => q.x1)) - Math.min(...r.map((q) => q.x0)) : 0;
  const spreadY = r.length ? Math.max(...r.map((q) => q.y1)) - Math.min(...r.map((q) => q.y0)) : 0;
  const axis = spreadX >= spreadY ? 'x' : 'y';
  const sorted = r.slice().sort((a, b) => (axis === 'x' ? a.x0 - b.x0 : a.y0 - b.y0));
  const gaps = sorted.slice(1).map((q, i) => (axis === 'x' ? q.x0 - sorted[i].x1 : q.y0 - sorted[i].y1));
  const same = gaps.length && gaps.every((v) => Math.abs(v - gaps[0]) < 0.06);
  const gapIn = h('input', { class: 'num', inputmode: 'decimal', value: same ? fmtIn(gaps[0]) : '', placeholder: '3', 'aria-label': `Gap between pieces, ${axis === 'x' ? 'side by side' : 'stacked'}, in inches`, enterkeyhint: 'done' });
  gapIn.addEventListener('change', () => {
    const v = gapIn.value.trim() === '0' ? 0 : parseInches(gapIn.value);
    if (v == null || v < 0 || v > 60) { hooks.toast('Enter a gap like 2 or 2.5'); return; }
    groupOp((rects) => setGap(rects, axis, v));
  });
  gapIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') gapIn.blur(); });
  row.append(h('span', { class: 'chip' }, `${n} selected`));
  if (pcs.length >= 2) {
    row.append(
      btn('alL', '', () => groupOp((q) => align(q, 'left')), { aria: 'Line up left edges', hideLabel: true, class: 'sm' }),
      btn('alC', '', () => groupOp((q) => align(q, 'hcenter')), { aria: 'Line up centers (across)', hideLabel: true, class: 'sm' }),
      btn('alR', '', () => groupOp((q) => align(q, 'right')), { aria: 'Line up right edges', hideLabel: true, class: 'sm' }),
      btn('alT', '', () => groupOp((q) => align(q, 'top')), { aria: 'Line up tops', hideLabel: true, class: 'sm' }),
      btn('alM', '', () => groupOp((q) => align(q, 'vmiddle')), { aria: 'Line up middles', hideLabel: true, class: 'sm' }),
      btn('alB', '', () => groupOp((q) => align(q, 'bottom')), { aria: 'Line up bottoms', hideLabel: true, class: 'sm' }),
      sep(),
      btn('diH', '', () => groupOp((q) => distribute(q, 'x')), { aria: 'Space evenly across', hideLabel: true, class: 'sm', attrs: { disabled: pcs.length < 3 || null } }),
      btn('diV', '', () => groupOp((q) => distribute(q, 'y')), { aria: 'Space evenly up and down', hideLabel: true, class: 'sm', attrs: { disabled: pcs.length < 3 || null } }),
      h('label', { class: 'wh one gap' }, h('span', {}, axis === 'x' ? 'Gap ↔' : 'Gap ↕'), gapIn),
    );
    if (w.kind === 'stairs') row.append(btn('stairs', 'Follow stairs', () => groupOp((q, ww) => followStairs(q, (x) => lineY(ww, x), ww.eyeLevel ?? 57))));
  }
  row.append(btn('dup', 'Copy', duplicateSel, { aria: 'Duplicate' }), btn('trash', 'Delete', deleteSel, { class: 'danger' }), sep(), multiToggle());
}

// ---- pickers ----
function framePicker() {
  openSheet('Add a frame', (b, close) => {
    let color = 'black', mat = true;
    const colors = h('div', { class: 'seg' }, ...Object.keys(FRAME_COLORS).map((c) => h('button', { type: 'button', class: c === color ? 'on' : '', onclick: (e) => { color = c; colors.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === e.currentTarget)); } }, h('i', { class: 'sw', style: `background:${FRAME_COLORS[c]}` }), c[0].toUpperCase() + c.slice(1))));
    const matBox = h('input', { type: 'checkbox', checked: true, onchange: (e) => { mat = e.target.checked; } });
    const grid = h('div', { class: 'sizes' });
    for (const [a, c] of FRAME_SIZES) {
      grid.append(h('button', { type: 'button', class: 'size', onclick: () => {
        const frame = { size: [a, c], color, border: 1, mat: mat && a >= 8 ? [a - 3, c - 3] : mat && a >= 5 ? [a - 1, c - 1] : null };
        close(); addPiece({ kind: 'frame', frame, label: '' });
      } }, h('i', { class: 'ratio', style: `aspect-ratio:${a}/${c}` }), `${a}×${c}`));
    }
    const cw = h('input', { inputmode: 'decimal', placeholder: 'width' }), ch = h('input', { inputmode: 'decimal', placeholder: 'height' });
    b.append(
      field('Frame color', colors),
      h('label', { class: 'check' }, matBox, h('span', {}, 'With a mat (the white border inside the frame)')),
      h('p', { class: 'hint' }, 'Sizes are the picture size. The frame adds about 1" on each side.'),
      grid,
      h('div', { class: 'row' }, field('Custom width', cw), field('Custom height', ch), h('button', { class: 'b', type: 'button', onclick: () => {
        const x = parseInches(cw.value), y = parseInches(ch.value);
        if (!x || !y || x < 2 || y < 2 || x > 118 || y > 118) { hooks.toast('Enter a width and height between 2" and 118"'); return; }
        close(); addPiece({ kind: 'frame', frame: { size: [Math.min(x, y), Math.max(x, y)], color, border: 1, mat: null }, landscape: x > y });
      } }, 'Add')),
    );
  });
}

function printPicker() {
  openSheet('Add a print or other art', (b, close) => {
    const label = h('input', { placeholder: 'e.g. Ocean print', maxlength: 80 });
    const wv = h('input', { inputmode: 'decimal', value: '24' }), hv = h('input', { inputmode: 'decimal', value: '36' });
    b.append(
      h('p', { class: 'hint' }, 'For art that comes ready to hang: canvas, framed prints, mirrors, signs. Paste or pick its picture afterwards to see it for real.'),
      field('Name', label),
      h('div', { class: 'row' }, field('Width', wv), field('Height', hv)),
      h('div', { class: 'row end' }, h('button', { class: 'b', type: 'button', onclick: () => {
        const x = parseInches(wv.value), y = parseInches(hv.value);
        if (!x || !y || x < 2 || y < 2 || x > 120 || y > 120) { hooks.toast('Enter a width and height between 2" and 120"'); return; }
        close(); addPiece({ kind: 'print', w: x, h: y, label: label.value.trim().slice(0, 80) });
      } }, 'Put on the wall')),
    );
  });
}

function furniturePicker() {
  openSheet('Add furniture or a plant', (b, close) => {
    b.append(h('p', { class: 'hint' }, 'Stand-ins at real size, so you can see the art above the couch or beside a plant. Change the size after adding.'));
    const grid = h('div', { class: 'sizes' });
    for (const [k, f] of Object.entries(FURNITURE)) grid.append(h('button', { type: 'button', class: 'size wide', onclick: () => { close(); addFurniture(k); } }, f.label, h('small', {}, `${f.w}×${f.h}"`)));
    b.append(grid);
  });
}
export { framePicker, printPicker, furniturePicker };
