// Draws a wall and everything on it as SVG markup, in inches (y flipped for the screen).
import { wallSize, lineY, rectOf, FRAME_COLORS, openingSize } from './model.js';
import { stairGeom } from './stairs.js';
import { fmtIn } from './units.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => +(+v).toFixed(3);

// SVG presentation attributes can't use CSS variables everywhere (Safari), so swap in the computed colors.
const VARS = ['--wall', '--wall-edge', '--stair', '--stair-edge', '--muted', '--eye', '--guide', '--sel'];
function themed(svg) {
  if (typeof document === 'undefined') return svg;
  const cs = getComputedStyle(document.documentElement);
  const pal = Object.fromEntries(VARS.map((v) => [v, cs.getPropertyValue(v).trim()]));
  return svg.replace(/var\((--[\w-]+)\)/g, (m, v) => pal[v] || m);
}

export function wallShape(wall) {
  const { width: W, height: H } = wallSize(wall);
  if (wall.kind !== 'stairs') return { W, H, g: null, top: [{ x: 0, y: H }, { x: W, y: H }] };
  const g = stairGeom(wall.stairs);
  const xs = new Set([0, W]);
  for (let x = 0; x <= W; x += 2) xs.add(x);
  g.nosings.forEach((p) => { xs.add(p.x); xs.add(p.x - wall.stairs.run); xs.add(p.x + wall.stairs.run); });
  const top = [...xs].filter((x) => x >= 0 && x <= W).sort((a, b) => a - b).map((x) => ({ x, y: g.topY(x) }));
  return { W, H, g, top };
}

const hue = (s) => { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };

function furnitureSVG(f, Y, base, stroke) {
  const x0 = f.x - f.w / 2, x1 = f.x + f.w / 2, yb = Y(base), yt = Y(base + f.h), w = f.w, hh = f.h;
  const fill = '#cbc3b6', dk = '#a79e90';
  const S = `stroke="${stroke}" stroke-width="1" vector-effect="non-scaling-stroke"`;
  switch (f.type) {
    case 'sofa': case 'loveseat': case 'armchair':
      return `<rect x="${n(x0 + w * 0.08)}" y="${n(yt)}" width="${n(w * 0.84)}" height="${n(hh * 0.55)}" rx="${n(hh * 0.12)}" fill="${dk}" ${S}/>
        <rect x="${n(x0)}" y="${n(yt + hh * 0.38)}" width="${n(w)}" height="${n(hh * 0.5)}" rx="${n(hh * 0.1)}" fill="${fill}" ${S}/>
        <rect x="${n(x0 + w * 0.06)}" y="${n(yb - hh * 0.12)}" width="${n(hh * 0.1)}" height="${n(hh * 0.12)}" fill="${dk}"/>
        <rect x="${n(x1 - w * 0.06 - hh * 0.1)}" y="${n(yb - hh * 0.12)}" width="${n(hh * 0.1)}" height="${n(hh * 0.12)}" fill="${dk}"/>`;
    case 'console': case 'sideboard': case 'bench': {
      const legs = f.type === 'sideboard' ? 0.75 : 0.12;
      return `<rect x="${n(x0)}" y="${n(yt)}" width="${n(w)}" height="${n(hh * legs)}" fill="${fill}" ${S}/>
        <rect x="${n(x0 + w * 0.04)}" y="${n(yt)}" width="${n(Math.max(1, w * 0.03))}" height="${n(hh)}" fill="${dk}"/>
        <rect x="${n(x1 - w * 0.04 - Math.max(1, w * 0.03))}" y="${n(yt)}" width="${n(Math.max(1, w * 0.03))}" height="${n(hh)}" fill="${dk}"/>`;
    }
    case 'lamp':
      return `<path d="M${n(x0)} ${n(yt + hh * 0.18)} L${n(x0 + w * 0.2)} ${n(yt)} L${n(x1 - w * 0.2)} ${n(yt)} L${n(x1)} ${n(yt + hh * 0.18)} Z" fill="#e8dfcd" ${S}/>
        <rect x="${n(f.x - 0.5)}" y="${n(yt + hh * 0.18)}" width="1" height="${n(hh * 0.8)}" fill="${dk}"/>
        <ellipse cx="${n(f.x)}" cy="${n(yb - 0.6)}" rx="${n(w * 0.35)}" ry="0.8" fill="${dk}"/>`;
    case 'tallplant': case 'smallplant': {
      const pot = hh * 0.28, leaves = [];
      for (let i = 0; i < 7; i++) {
        const a = -70 + i * 23, r = hh * (0.42 + (i % 3) * 0.08);
        const cx = f.x + Math.sin((a * Math.PI) / 180) * w * 0.32, cy = yb - pot - Math.cos((a * Math.PI) / 180) * r * 0.75;
        leaves.push(`<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(w * 0.13)}" ry="${n(hh * 0.16)}" transform="rotate(${a} ${n(cx)} ${n(cy)})" fill="#7f9a6d" ${S}/>`);
      }
      return `${leaves.join('')}<path d="M${n(f.x - w * 0.28)} ${n(yb - pot)} L${n(f.x + w * 0.28)} ${n(yb - pot)} L${n(f.x + w * 0.22)} ${n(yb)} L${n(f.x - w * 0.22)} ${n(yb)} Z" fill="#d9d2c4" ${S}/>`;
    }
    default:
      return `<rect x="${n(x0)}" y="${n(yt)}" width="${n(w)}" height="${n(hh)}" rx="${n(Math.min(w, hh) * 0.1)}" fill="${fill}" ${S}/>`;
  }
}

function featureSVG(f, Y) {
  const x = f.x, y = Y(f.y + f.h), w = f.w, hh = f.h;
  const S = 'stroke="#8b847a" stroke-width="1" vector-effect="non-scaling-stroke"';
  switch (f.type) {
    case 'door': return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(hh)}" fill="#e2dccf" ${S}/><circle cx="${n(x + w * 0.85)}" cy="${n(y + hh * 0.52)}" r="1.1" fill="#8b847a"/>`;
    case 'window': return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(hh)}" fill="#dfe9ee" ${S}/><path d="M${n(x + w / 2)} ${n(y)}v${n(hh)}M${n(x)} ${n(y + hh / 2)}h${n(w)}" ${S}/>`;
    case 'tv': return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(hh)}" rx="0.6" fill="#2a2927"/>`;
    default: return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(hh)}" rx="0.4" fill="#f4f1ea" ${S}/>`;
  }
}

function imageSVG(p, photo, url, box, clipId) {
  const im = p.image || {};
  const s = Math.max(box.w / photo.pxW, box.h / photo.pxH) * (im.zoom || 1);
  const iw = photo.pxW * s, ih = photo.pxH * s;
  const ix = box.x + (box.w - iw) / 2 + (im.ox || 0) * (iw - box.w) / 2;
  const iy = box.y + (box.h - ih) / 2 + (im.oy || 0) * (ih - box.h) / 2;
  return `<image href="${esc(url)}" x="${n(ix)}" y="${n(iy)}" width="${n(iw)}" height="${n(ih)}" preserveAspectRatio="none" clip-path="url(#${clipId})"/>`;
}

function pieceSVG(p, Y, o) {
  const r = rectOf(p);
  const x = r.x0, y = Y(r.y1), w = p.w, hh = p.h;
  const id = o.idp + p.id;
  const rx = p.shape === 'rounded' ? Math.min(w, hh) / 2 : p.shape === 'oval' ? 0 : Math.min(0.15, w / 20);
  const outline = p.shape === 'oval'
    ? `<ellipse cx="${n(p.cx)}" cy="${n(Y(p.cy))}" rx="${n(w / 2)}" ry="${n(hh / 2)}"`
    : `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(hh)}" rx="${n(rx)}"`;
  const photo = p.image && o.photos.get(p.image.photoId);
  const url = photo && o.photoUrl(photo);
  let inner = '', box = { x, y, w, h: hh };
  let out = `<clipPath id="o${id}">${outline}/></clipPath>`;
  if (p.frame) {
    const b = Math.min(p.frame.border ?? 1, w / 3, hh / 3);
    out += `${outline} fill="${FRAME_COLORS[p.frame.color] || FRAME_COLORS.black}" filter="url(#${o.idp}sh)"/>`;
    const op = openingSize(p.frame, p.landscape);
    const iw = Math.max(0.5, w - 2 * b), ih = Math.max(0.5, hh - 2 * b);
    if (p.frame.mat) inner += `<rect x="${n(x + b)}" y="${n(y + b)}" width="${n(iw)}" height="${n(ih)}" fill="#fbfaf6"/>`;
    const ow = p.frame.mat ? Math.min(op.w, iw) : iw, oh = p.frame.mat ? Math.min(op.h, ih) : ih;
    box = { x: p.cx - ow / 2, y: Y(p.cy) - oh / 2, w: ow, h: oh };
    if (p.frame.mat) inner += `<rect x="${n(box.x - 0.12)}" y="${n(box.y - 0.12)}" width="${n(ow + 0.24)}" height="${n(oh + 0.24)}" fill="#e9e5dc"/>`;
  } else {
    out += `${outline} fill="#d7d1c6" filter="url(#${o.idp}sh)"/>`;
  }
  out += `<clipPath id="i${id}"><rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}"/></clipPath>`;
  if (url) {
    inner += `<g clip-path="url(#o${id})">${imageSVG(p, photo, url, box, 'i' + id)}</g>`;
  } else {
    const fill = p.frame ? '#ebe7df' : `hsl(${hue(p.label || p.id)} 18% 78%)`;
    inner += `<g clip-path="url(#o${id})"><rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" fill="${fill}"/></g>`;
    if (o.mode !== 'thumb') {
      const fs = Math.min(box.w / 8, box.h / 5, 13 / o.scale);
      const t = p.label || (p.kind === 'print' ? 'Print' : p.frame ? 'Empty frame' : 'Piece');
      inner += `<text x="${n(p.cx)}" y="${n(Y(p.cy))}" font-size="${n(fs)}" text-anchor="middle" dominant-baseline="middle" fill="#5d574e" class="pl">${esc(t.length > 26 ? t.slice(0, 25) + '…' : t)}</text>`;
      if (p.kind === 'print' && box.h > fs * 3) inner += `<text x="${n(p.cx)}" y="${n(Y(p.cy) + fs * 1.4)}" font-size="${n(fs * 0.75)}" text-anchor="middle" fill="#7b746a">${esc(fmtIn(p.w))} × ${esc(fmtIn(p.h))}</text>`;
    }
  }
  return `<g class="pc" data-id="${esc(p.id)}">${out}${inner}</g>`;
}

// o: {photos, photoUrl, sel:Set, mode:'flat'|'room'|'thumb', scale (px/in), guides, idp, showPhotoBg}
export function drawWall(wall, o) {
  const { W, H, g, top } = wallShape(wall);
  const Y = (y) => H - y;
  const px = (v) => v / (o.scale || 1);
  const parts = [];
  parts.push(`<defs><filter id="${o.idp}sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="${n(o.mode === 'room' ? 0.6 : 0.35)}" stdDeviation="${n(o.mode === 'room' ? 0.7 : 0.45)}" flood-color="#000" flood-opacity="${o.mode === 'room' ? 0.32 : 0.2}"/></filter></defs>`);
  if (o.mode !== 'room') {
    const poly = [{ x: 0, y: 0 }, { x: W, y: 0 }, ...top.slice().reverse()];
    parts.push(`<polygon class="wall" points="${poly.map((p) => `${n(p.x)},${n(Y(p.y))}`).join(' ')}" fill="var(--wall)" stroke="var(--wall-edge)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`);
    if (o.bg) parts.push(o.bg);
    for (const f of wall.features) parts.push(featureSVG(f, Y));
    if (g) {
      parts.push(`<polygon points="${g.outline.map((p) => `${n(p.x)},${n(Y(p.y))}`).join(' ')}" fill="var(--stair)" stroke="var(--stair-edge)" stroke-width="1" vector-effect="non-scaling-stroke"/>`);
      if (!g.ceilingMeasured && o.mode === 'flat') parts.push(`<polyline points="${top.map((p) => `${n(p.x)},${n(Y(p.y))}`).join(' ')}" fill="none" stroke="var(--muted)" stroke-dasharray="6 5" stroke-width="1" vector-effect="non-scaling-stroke"/><text x="${n(W / 2)}" y="${n(Y(g.topY(W / 2)) + px(16))}" font-size="${n(px(12))}" text-anchor="middle" fill="var(--muted)">ceiling not measured</text>`);
    }
    if (o.mode === 'flat') {
      const eye = wall.eyeLevel ?? 57;
      const pts = g ? top.map((p) => `${n(p.x)},${n(Y(g.lineY(p.x) + eye))}`).join(' ') : `0,${n(Y(eye))} ${n(W)},${n(Y(eye))}`;
      parts.push(`<polyline class="eye" points="${pts}" fill="none" stroke="var(--eye)" stroke-width="1" stroke-dasharray="2 6" vector-effect="non-scaling-stroke"/>`);
      parts.push(`<text x="${n(px(6))}" y="${n(Y((g ? g.lineY(0) : 0) + eye) - px(5))}" font-size="${n(px(11))}" fill="var(--eye)">eye level ${esc(fmtIn(eye))}</text>`);
    }
  }
  for (const f of wall.furniture) {
    if (o.mode === 'room' && f.inPhoto) continue;
    parts.push(`<g class="fu" data-id="${esc(f.id)}">${furnitureSVG(f, Y, lineY(wall, f.x), '#8d8478')}</g>`);
  }
  const pieces = wall.pieces.slice().sort((a, b) => (a.z || 0) - (b.z || 0));
  for (const p of pieces) parts.push(pieceSVG(p, Y, o));
  if (o.mode !== 'thumb') parts.push(`<g class="ov">${overlaySVG(wall, o)}</g>`);
  return { svg: themed(parts.join('')), W, H };
}

// Guides, selection outlines, handles and the box-select rectangle.
export function overlaySVG(wall, o) {
  const { W, H, g, top } = wallShape(wall);
  const Y = (y) => H - y;
  const px = (v) => v / (o.scale || 1);
  const parts = [];
  for (const gd of o.guides || []) {
    if (gd.kind === 'gap') {
      const yy = Y(gd.y ?? 0);
      if (gd.axis === 'x') parts.push(`<path d="M${n(gd.from)} ${n(yy)}H${n(gd.to)}" stroke="var(--guide)" stroke-width="1.5" vector-effect="non-scaling-stroke"/><text x="${n((gd.from + gd.to) / 2)}" y="${n(yy - px(5))}" font-size="${n(px(11))}" text-anchor="middle" fill="var(--guide)">${esc(gd.label)}</text>`);
      else parts.push(`<path d="M${n(gd.x ?? 0)} ${n(Y(gd.from))}V${n(Y(gd.to))}" stroke="var(--guide)" stroke-width="1.5" vector-effect="non-scaling-stroke"/><text x="${n((gd.x ?? 0) + px(5))}" y="${n(Y((gd.from + gd.to) / 2))}" font-size="${n(px(11))}" fill="var(--guide)">${esc(gd.label)}</text>`);
    } else if (gd.axis === 'x') parts.push(`<path d="M${n(gd.at)} ${n(Y(H) - 2)}V${n(Y(0) + 2)}" stroke="var(--guide)" stroke-width="1" vector-effect="non-scaling-stroke"/>`);
    else if (gd.kind === 'eye' && g) parts.push(`<polyline points="${top.map((p) => `${n(p.x)},${n(Y(g.lineY(p.x) + (wall.eyeLevel ?? 57)))}`).join(' ')}" fill="none" stroke="var(--guide)" stroke-width="1.2" vector-effect="non-scaling-stroke"/>`);
    else parts.push(`<path d="M-2 ${n(Y(gd.at))}H${n(W + 2)}" stroke="var(--guide)" stroke-width="1" vector-effect="non-scaling-stroke"/>`);
  }
  const sel = o.sel || new Set();
  const one = sel.size === 1;
  for (const p of wall.pieces) {
    if (!sel.has(p.id)) continue;
    const r = rectOf(p);
    parts.push(`<rect x="${n(r.x0)}" y="${n(Y(r.y1))}" width="${n(p.w)}" height="${n(p.h)}" fill="none" stroke="var(--sel)" stroke-width="2" ${one ? '' : 'stroke-dasharray="6 4"'} vector-effect="non-scaling-stroke" pointer-events="none"/>`);
    if (one) for (const [hn, hx, hy] of [['nw', r.x0, r.y1], ['ne', r.x1, r.y1], ['sw', r.x0, r.y0], ['se', r.x1, r.y0]]) {
      parts.push(`<circle class="hd" data-handle="${hn}" cx="${n(hx)}" cy="${n(Y(hy))}" r="${n(px(9))}" fill="#fff" stroke="var(--sel)" stroke-width="2" vector-effect="non-scaling-stroke"/>`);
    }
  }
  for (const f of wall.furniture) {
    if (!sel.has(f.id) || (o.mode === 'room' && f.inPhoto)) continue;
    const base = lineY(wall, f.x);
    parts.push(`<rect x="${n(f.x - f.w / 2)}" y="${n(Y(base + f.h))}" width="${n(f.w)}" height="${n(f.h)}" fill="none" stroke="var(--sel)" stroke-width="2" stroke-dasharray="${one ? '0' : '6 4'}" vector-effect="non-scaling-stroke" pointer-events="none"/>`);
  }
  if (o.box) parts.push(`<rect x="${n(Math.min(o.box.x0, o.box.x1))}" y="${n(Y(Math.max(o.box.y0, o.box.y1)))}" width="${n(Math.abs(o.box.x1 - o.box.x0))}" height="${n(Math.abs(o.box.y1 - o.box.y0))}" fill="rgba(37,99,235,.08)" stroke="var(--sel)" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`);
  return themed(parts.join(''));
}
