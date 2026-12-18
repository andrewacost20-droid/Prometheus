// Details of one piece: frame, mat, shape, name, link, hanging, and the photo inside.
import { S, hooks } from './ctx.js';
import { h, openSheet, field } from './ui.js';
import { store, pushUndo, saveWall } from './store.js';
import { FRAME_SIZES, FRAME_COLORS, outerSize, openingSize, defaultHanger } from './model.js';
import { parseInches, fmtIn } from './units.js';
import { printPpi, ppiRating } from './print.js';
import { photoUrl } from './images.js';
import { esc } from './draw.js';
import { curWall, edit } from './act.js';
import { openLibrary, openPaste } from './library.js';

const seg = (opts, cur, onPick) => {
  const el = h('div', { class: 'seg' });
  for (const [k, label] of opts) el.append(h('button', { type: 'button', class: k === cur ? 'on' : '', onclick: () => onPick(k) }, label));
  return el;
};

export function sharpness(p, photo) {
  if (!photo || photo.kind !== 'photo' || !photo.pxW) return null;
  const op = p.frame ? openingSize(p.frame, p.landscape) : { w: p.w, h: p.h };
  const ppi = printPpi(photo, op, p.image?.zoom || 1);
  const r = ppiRating(ppi), size = `${fmtIn(op.w)}×${fmtIn(op.h)}`;
  const text = r === 'good' ? `Sharp at ${size} (${Math.round(ppi)} pixels per inch).`
    : r === 'soft' ? `May look soft at ${size} (${Math.round(ppi)} pixels per inch). Fine from a few steps back.`
      : `Too small to print sharply at ${size} (${Math.round(ppi)} pixels per inch). Use a smaller frame or a bigger photo.`;
  return { r, text };
}

export function openDetails(id) {
  const piece = () => curWall()?.pieces.find((p) => p.id === id);
  if (!piece()) return;
  const set = (fn) => { edit((w) => { const q = w.pieces.find((p) => p.id === id); if (q) fn(q, w); }); draw(); };
  let body;
  const draw = () => {
    const p = piece();
    if (!p || !body) return;
    body.innerHTML = '';
    const photo = p.image && store.photos.get(p.image.photoId);
    body.append(field('What is it', seg([['frame', 'Frame'], ['print', 'Print or canvas, no frame']], p.frame ? 'frame' : 'print', (k) => set((q) => {
      if (k === 'frame' && !q.frame) {
        const a = Math.max(2, q.w - 2), c = Math.max(2, q.h - 2);
        q.kind = 'frame'; q.frame = { size: [Math.min(a, c), Math.max(a, c)], color: 'black', border: 1, mat: null }; q.landscape = a > c;
        Object.assign(q, outerSize(q.frame, q.landscape));
      } else if (k === 'print' && q.frame) { q.kind = 'print'; q.frame = null; }
    }))));
    if (p.frame) {
      const f = p.frame;
      const std = FRAME_SIZES.find(([a, c]) => a === f.size[0] && c === f.size[1]);
      const sizeSel = h('select', { onchange: (e) => set((q) => { const [a, c] = e.target.value.split('x').map(Number); const mat = q.frame.mat && a - (q.frame.size[0] - q.frame.mat[0]) >= 2 ? [a - (q.frame.size[0] - q.frame.mat[0]), c - (q.frame.size[1] - q.frame.mat[1])] : null; q.frame = { ...q.frame, size: [a, c], mat }; Object.assign(q, outerSize(q.frame, q.landscape)); q.hanger = { ...defaultHanger(q.w), drop: q.hanger?.drop ?? 1 }; }) },
        ...FRAME_SIZES.map(([a, c]) => h('option', { value: `${a}x${c}`, selected: std && std[0] === a && std[1] === c ? true : null }, `${a}×${c}`)),
        std ? null : h('option', { value: `${f.size[0]}x${f.size[1]}`, selected: true }, `${fmtIn(f.size[0])}×${fmtIn(f.size[1])} (custom)`));
      const mats = FRAME_SIZES.filter(([a, c]) => a <= f.size[0] - 1 && c <= f.size[1] - 1);
      const matSel = h('select', { onchange: (e) => set((q) => { q.frame = { ...q.frame, mat: e.target.value ? e.target.value.split('x').map(Number) : null }; }) },
        h('option', { value: '' }, 'No mat'),
        ...mats.map(([a, c]) => h('option', { value: `${a}x${c}`, selected: f.mat && f.mat[0] === a && f.mat[1] === c ? true : null }, `Mat for a ${a}×${c} picture`)),
        f.mat && !mats.some(([a, c]) => a === f.mat[0] && c === f.mat[1]) ? h('option', { value: `${f.mat[0]}x${f.mat[1]}`, selected: true }, `Mat for ${fmtIn(f.mat[0])}×${fmtIn(f.mat[1])}`) : null);
      const border = h('input', { inputmode: 'decimal', value: fmtIn(f.border ?? 1) });
      border.addEventListener('change', () => { const v = border.value.trim() === '0' ? 0 : parseInches(border.value); if (v == null || v > 6) { border.value = fmtIn(f.border ?? 1); return; } set((q) => { q.frame = { ...q.frame, border: v }; Object.assign(q, outerSize(q.frame, q.landscape)); }); });
      body.append(
        h('div', { class: 'row' }, field('Frame size (the picture inside)', sizeSel), field('Frame width', border, 'Each side, in inches')),
        field('Turn', seg([['p', 'Tall'], ['l', 'Wide']], p.landscape ? 'l' : 'p', (k) => set((q) => { q.landscape = k === 'l'; Object.assign(q, outerSize(q.frame, q.landscape)); }))),
        field('Color', seg(Object.keys(FRAME_COLORS).map((c) => [c, c[0].toUpperCase() + c.slice(1)]), f.color, (c) => set((q) => { q.frame = { ...q.frame, color: c }; }))),
        field('Mat (the white border inside the frame)', matSel),
        h('p', { class: 'hint' }, `Outside of the frame: ${fmtIn(p.w)} × ${fmtIn(p.h)}.`));
    }
    body.append(field('Shape', seg([['rect', 'Rectangle'], ['rounded', 'Rounded'], ['oval', 'Oval or round']], p.shape || 'rect', (k) => set((q) => { q.shape = k; }))));

    // The picture inside.
    body.append(h('h3', {}, 'Picture'));
    if (photo) {
      const url = photoUrl(photo);
      const op = p.frame ? openingSize(p.frame, p.landscape) : { w: p.w, h: p.h };
      const im = p.image;
      const s = Math.max(op.w / photo.pxW, op.h / photo.pxH) * (im.zoom || 1);
      const iw = photo.pxW * s, ih = photo.pxH * s;
      const ix = (op.w - iw) / 2 + (im.ox || 0) * (iw - op.w) / 2, iy = (op.h - ih) / 2 + (im.oy || 0) * (ih - op.h) / 2;
      const crop = h('div', { class: 'crop', 'aria-label': 'Drag to move the picture inside the frame' });
      crop.innerHTML = `<svg viewBox="0 0 ${op.w} ${op.h}" preserveAspectRatio="xMidYMid meet"><image href="${esc(url)}" x="${ix}" y="${iy}" width="${iw}" height="${ih}" preserveAspectRatio="none"/></svg>`;
      let drag = null;
      crop.addEventListener('pointerdown', (e) => { crop.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, ox: im.ox || 0, oy: im.oy || 0, moved: false, before: JSON.stringify(curWall()) }; });
      crop.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const r = crop.getBoundingClientRect(), k = op.w / r.width;
        const ex = (iw - op.w) / 2 || 1e9, ey = (ih - op.h) / 2 || 1e9;
        const ox = Math.max(-1, Math.min(1, drag.ox + ((e.clientX - drag.x) * k) / ex)), oy = Math.max(-1, Math.min(1, drag.oy + ((e.clientY - drag.y) * k) / ey));
        drag.moved = true;
        const w = curWall(), q = w.pieces.find((x) => x.id === id);
        q.image = { ...q.image, ox, oy };
        const imgEl = crop.querySelector('image');
        imgEl.setAttribute('x', (op.w - iw) / 2 + ox * (iw - op.w) / 2); imgEl.setAttribute('y', (op.h - ih) / 2 + oy * (ih - op.h) / 2);
      });
      const end = () => { if (drag?.moved) { pushUndo(JSON.parse(drag.before)); saveWall(curWall()); hooks.render(); } drag = null; };
      crop.addEventListener('pointerup', end); crop.addEventListener('pointercancel', end);
      const zoom = h('input', { type: 'range', min: '1', max: '3', step: '0.05', value: String(im.zoom || 1), 'aria-label': 'Zoom the picture' });
      zoom.addEventListener('change', () => set((q) => { q.image = { ...q.image, zoom: +zoom.value }; }));
      const sh = sharpness(p, photo);
      body.append(crop, h('p', { class: 'hint' }, 'Drag the picture to choose what shows in the frame.'), field('Zoom', zoom));
      if (sh) body.append(h('p', { class: sh.r === 'good' ? 'hint' : 'err' }, sh.text));
    }
    body.append(h('div', { class: 'row' },
      h('button', { type: 'button', class: 'b ghost sm', onclick: () => openLibrary(id) }, photo ? 'Change photo' : 'Choose a photo'),
      h('button', { type: 'button', class: 'b ghost sm', onclick: () => openPaste(id) }, 'Paste a picture'),
      photo ? h('button', { type: 'button', class: 'b ghost sm', onclick: () => set((q) => { q.image = null; }) }, 'Remove picture') : null));

    // Name, store, link.
    const label = h('input', { value: p.label || '', maxlength: 80, placeholder: 'e.g. Beach print' });
    label.addEventListener('change', () => set((q) => { q.label = label.value.trim().slice(0, 80); }));
    const shop = h('input', { value: p.store || '', maxlength: 60, placeholder: 'e.g. Target' });
    shop.addEventListener('change', () => set((q) => { q.store = shop.value.trim().slice(0, 60); }));
    const price = h('input', { value: p.price || '', maxlength: 20, placeholder: 'e.g. $49' });
    price.addEventListener('change', () => set((q) => { q.price = price.value.trim().slice(0, 20); }));
    const link = h('input', { value: p.link || '', inputmode: 'url', placeholder: 'https://…', maxlength: 500 });
    const linkErr = h('p', { class: 'err' });
    link.addEventListener('change', () => {
      const v = link.value.trim();
      let ok = !v;
      try { ok = ok || new URL(v).protocol === 'https:'; } catch { ok = false; }
      if (!ok) { linkErr.textContent = 'Use a full web address that starts with https://'; return; }
      linkErr.textContent = '';
      set((q) => { q.link = v; });
    });
    body.append(h('h3', {}, 'Name and where to buy'), field('Name', label), h('div', { class: 'row' }, field('Store', shop), field('Price', price)), field('Link', link), linkErr);
    if (p.link) body.append(h('a', { class: 'b ghost sm', href: p.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open the store page'));
    if (p.sizeFromListing) body.append(h('p', { class: 'hint' }, 'The size came from the store listing. Check it before you buy: sometimes it’s the picture, sometimes the outside of the frame.'));

    // Hanging.
    const hg = p.hanger || defaultHanger(p.w);
    const drop = h('input', { inputmode: 'decimal', value: fmtIn(hg.drop) });
    drop.addEventListener('change', () => { const v = drop.value.trim() === '0' ? 0 : parseInches(drop.value); if (v == null || v > p.h) { drop.value = fmtIn(hg.drop); return; } set((q) => { q.hanger = { ...(q.hanger || hg), drop: v }; }); });
    const spacing = h('input', { inputmode: 'decimal', value: fmtIn(hg.spacing || 0) });
    spacing.addEventListener('change', () => { const v = parseInches(spacing.value); if (v == null || v > p.w) { spacing.value = fmtIn(hg.spacing); return; } set((q) => { q.hanger = { ...(q.hanger || hg), spacing: v }; }); });
    body.append(h('h3', {}, 'Hanging'),
      field('Hooks', seg([['1', '1 nail'], ['2', '2 nails']], String(hg.count), (k) => set((q) => { q.hanger = { ...(q.hanger || hg), count: +k, spacing: +k === 2 ? (q.hanger?.spacing || Math.round(q.w * 4) / 8) : 0 }; }))),
      h('div', { class: 'row' }, field('Hook below the top', drop, 'Pull the wire or hook up tight and measure from the top edge'), hg.count === 2 ? field('Between the 2 hooks', spacing) : null));
  };
  openSheet('Details', (b) => { body = b; draw(); });
}

hooks.openDetails = openDetails;
