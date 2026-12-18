// Tiny DOM helpers, icons, sheets and toasts.
import { hooks } from './ctx.js';

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v; // only for our own static markup (icons)
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

const P = {
  back: 'M15 18l-6-6 6-6',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-4',
  redo: 'M15 14l5-5-5-5M20 9H9a5 5 0 000 10h4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  plus: 'M12 5v14M5 12h14',
  frame: 'M4 4h16v16H4zM8 8h8v8H8z',
  photo: 'M4 6h16v12H4zM4 15l4-4 4 4 3-3 5 5M15 9h.01',
  art: 'M5 3h14v18H5zM8 15l3-4 2 3 2-2 2 3',
  sofa: 'M4 11V8a2 2 0 012-2h12a2 2 0 012 2v3M3 11h18v5H3zM5 16v2M19 16v2',
  paste: 'M9 4h6v3H9zM7 5H5v15h14V5h-2M9 12h6M9 16h4',
  shop: 'M6 7h12l-1 13H7zM9 7a3 3 0 016 0',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z',
  flip: 'M7 7h10l-3-3M17 17H7l3 3',
  front: 'M8 8h12v12H8zM4 4h12v2M4 4v12h2',
  backz: 'M4 4h12v12H4zM8 18v2h12V8h-2',
  dup: 'M8 8h12v12H8zM4 16V4h12',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 017.5-2',
  left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6',
  alL: 'M4 3v18M8 7h12v4H8zM8 14h7v4H8z', alC: 'M12 3v18M6 7h12v4H6zM8 14h8v4H8z', alR: 'M20 3v18M4 7h12v4H4zM9 14h7v4H9z',
  alT: 'M3 4h18M7 8h4v12H7zM14 8h4v7h-4z', alM: 'M3 12h18M7 5h4v14H7zM14 8h4v8h-4z', alB: 'M3 20h18M7 4h4v12H7zM14 9h4v7h-4z',
  diH: 'M4 4v16M20 4v16M9 8h6v8H9z', diV: 'M4 4h16M4 20h16M8 9h8v6H8z',
  stairs: 'M3 20h5v-5h5v-5h5V5h3',
  select: 'M4 4h4M4 4v4M20 4h-4M20 4v4M4 20h4M4 20v-4M20 20h-4M20 20v-4',
  details: 'M4 6h16M4 12h10M4 18h7',
  magnet: 'M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4z',
  close: 'M6 6l12 12M18 6L6 18',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  nail: 'M12 3v12M8 3h8M12 15l-2 6h4z',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  ruler: 'M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2',
  wall: 'M3 5h18v14H3zM3 12h18M9 5v7M15 12v7',
  minus: 'M5 12h14',
  arrows: 'M5 12h14M13 6l6 6-6 6',
};
export const icon = (name, label) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${P[name]}"/></svg>${label ? `<span>${label}</span>` : ''}`;

export const btn = (name, label, onclick, extra = {}) =>
  h('button', { type: 'button', class: `ib ${extra.class || ''}`, 'aria-label': extra.aria || label || name, title: extra.aria || label || name, html: icon(name, extra.hideLabel ? '' : label), onclick, ...extra.attrs });

let toastTimer;
export function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 3200);
}

// A bottom sheet (phone) / side panel (wide). Returns the body element.
export function openSheet(title, build, { wide = false, onClose } = {}) {
  const root = document.getElementById('sheet-root');
  root.innerHTML = '';
  const body = h('div', { class: 'sheet-body' });
  const close = () => { root.innerHTML = ''; root.classList.remove('on'); onClose?.(); hooks.render(); };
  const el = h('section', { class: `sheet ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-label': title },
    h('header', {}, h('h2', {}, title), btn('close', '', close, { aria: 'Close', hideLabel: true })),
    body);
  root.append(h('div', { class: 'scrim', onclick: close }), el);
  root.classList.add('on');
  build(body, close);
  return { body, close };
}
export function closeSheet() {
  const root = document.getElementById('sheet-root');
  if (root.classList.contains('on')) { root.innerHTML = ''; root.classList.remove('on'); }
}

// In-page confirm (alert/confirm are blocked in artifacts).
export function confirmIn(title, text, yesLabel, onYes) {
  openSheet(title, (b, close) => {
    b.append(h('p', {}, text), h('div', { class: 'row end' },
      h('button', { class: 'b ghost', onclick: close }, 'Cancel'),
      h('button', { class: 'b danger', onclick: () => { close(); onYes(); } }, yesLabel)));
  });
}

export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('small', {}, hint) : null);
}
