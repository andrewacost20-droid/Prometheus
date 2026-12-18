// The shopping list and the nail map.
import { hooks } from './ctx.js';
import { h, openSheet, toast } from './ui.js';
import { store } from './store.js';
import { shoppingList, shoppingText } from './shopping.js';
import { nailMap } from './nails.js';
import { drawWall } from './draw.js';
import { photoUrl } from './images.js';
import { curWall, photosById } from './act.js';
import { httpsLink } from './ops.js';

function copyButton(getText, pre) {
  return h('button', { type: 'button', class: 'b', onclick: async () => {
    try { await navigator.clipboard.writeText(getText()); toast('Copied'); } catch {
      pre.hidden = false;
      const r = document.createRange(); r.selectNodeContents(pre);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      toast('Selected. Copy it from the menu.');
    }
  } }, 'Copy');
}

export function openShopping(wallId) {
  openSheet('Shopping list', (b) => {
    let scope = wallId && store.walls.has(wallId) ? wallId : null;
    const draw = () => {
      b.innerHTML = '';
      const walls = scope ? [store.walls.get(scope)] : [...store.walls.values()];
      const list = shoppingList(walls, photosById());
      const text = shoppingText(list);
      const pre = h('pre', { class: 'out' });
      pre.textContent = text;
      if (wallId) b.append(h('div', { class: 'seg' },
        h('button', { type: 'button', class: scope ? 'on' : '', onclick: () => { scope = wallId; draw(); } }, 'This wall'),
        h('button', { type: 'button', class: scope ? '' : 'on', onclick: () => { scope = null; draw(); } }, 'All walls')));
      if (!list.frames.length && !list.art.length) { b.append(h('p', { class: 'hint' }, 'Nothing on the wall yet. Add frames or prints and they’ll be listed here.')); return; }
      b.append(pre, h('div', { class: 'row' }, copyButton(() => text, pre)));
      const links = list.art.filter((a) => httpsLink(a.link));
      if (links.length) {
        b.append(h('h3', {}, 'Store pages'));
        for (const a of links) b.append(h('a', { class: 'b ghost sm', href: httpsLink(a.link), target: '_blank', rel: 'noopener noreferrer' }, `${a.label}${a.store ? ` at ${a.store}` : ''}`));
        b.append(h('p', { class: 'hint' }, 'You buy on the store’s own page. Nothing is bought from here.'));
      }
      if (list.prints.length) b.append(h('p', { class: 'hint' }, 'Order prints at the size listed: it’s the opening of the mat, or of the frame when there’s no mat.'));
    };
    draw();
  });
}

export function openNails() {
  const w = curWall();
  if (!w) return;
  openSheet('Nail map', (b) => {
    let ref = 'left';
    const draw = () => {
      b.innerHTML = '';
      const map = nailMap(w, ref);
      if (!map.items.length) { b.append(h('p', { class: 'hint' }, 'Nothing on this wall yet.')); return; }
      const d = drawWall(w, { photos: store.photos, photoUrl, sel: new Set(), mode: 'thumb', scale: 1, idp: 'n' });
      const r = Math.max(d.W, d.H) / 90;
      const dots = map.items.map((it) => `<circle cx="${it.x}" cy="${d.H - it.y}" r="${r}" fill="#e5484d" stroke="#fff" stroke-width="${r / 3}"/><text x="${it.x + r * 1.3}" y="${d.H - it.y - r * 1.2}" font-size="${r * 2.6}" font-weight="800" fill="#e5484d" stroke="#fff" stroke-width="${r / 2.5}" paint-order="stroke">${it.n}</text>`).join('');
      const fig = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      fig.setAttribute('viewBox', `-4 -4 ${d.W + 8} ${d.H + 8}`);
      fig.setAttribute('class', 'nailfig');
      fig.setAttribute('role', 'img');
      fig.setAttribute('aria-label', `${w.name} with ${map.items.length} numbered nails`);
      fig.innerHTML = d.svg + dots;
      const text = [`${w.name}: nail map`, ...map.warnings, ...map.items.map((it) => it.text)].join('\n');
      const pre = h('pre', { class: 'out', hidden: true });
      pre.textContent = text;
      if (w.kind !== 'stairs') b.append(h('div', { class: 'seg' },
        h('button', { type: 'button', class: ref === 'left' ? 'on' : '', onclick: () => { ref = 'left'; draw(); } }, 'Measure from the left'),
        h('button', { type: 'button', class: ref === 'right' ? 'on' : '', onclick: () => { ref = 'right'; draw(); } }, 'From the right')));
      if (map.warnings.length) b.append(h('div', { class: 'warns' }, ...map.warnings.map((t) => h('p', {}, t))));
      b.append(fig,
        h('p', { class: 'hint' }, 'Each spot is where the nail goes in. It already allows for the hook or wire on the back, which you can set in each piece’s Details.'),
        h('ol', { class: 'nails' }, ...map.items.map((it) => h('li', {}, it.text))),
        h('div', { class: 'row' }, copyButton(() => text, pre)), pre);
    };
    draw();
  }, { wide: true });
}

hooks.openShopping = openShopping;
hooks.openNails = openNails;
