// The app shell: loading, the walls list, the editor screen, menus and routing.
import { S, hooks } from './ctx.js';
import { store, initStore, saveWall, deleteWall, canUndo, canRedo } from './store.js';
import { h, btn, icon, toast, openSheet, closeSheet, confirmIn } from './ui.js';
import { drawWall } from './draw.js';
import { wallSize, uid } from './model.js';
import { fmtIn } from './units.js';
import { photoUrl } from './images.js';
import { curWall } from './act.js';
import { mountFlat, renderCanvas, onKey, doUndo, resetView, zoomBy } from './editor.js';
import { renderBar } from './bars.js';
import { openSetup } from './setup.js';

const app = document.getElementById('app');
hooks.toast = toast;
hooks.closeSheet = closeSheet;
let screen = '';
let loadNote = false;

function go(hash) { if (location.hash !== hash) location.hash = hash; else render(); }
function syncRoute() {
  const m = location.hash.match(/^#w-([\w-]+)$/);
  const id = m && store.walls.has(m[1]) ? m[1] : null;
  if (id !== S.wallId) { S.wallId = id; S.sel = new Set(); S.multi = false; S.view = 'flat'; closeSheet(); }
}

function banner() {
  if (store.error) return h('div', { class: 'banner warn', role: 'status' }, `Your saved walls couldn’t be reached (${store.error}). Changes may not be saved.`);
  if (store.mode === 'local') return h('div', { class: 'banner', role: 'status' }, 'Saving on this device only');
  return null;
}

export function render() {
  if (!S.ready || store.mode === 'loading') {
    if (screen !== 'loading') { screen = 'loading'; app.innerHTML = ''; app.append(h('div', { class: 'loading' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, 'Loading your walls…'), h('p', { class: 'hint', id: 'slow', hidden: !loadNote }, 'Still loading. Your walls will appear as soon as the connection answers.'))); }
    const s = document.getElementById('slow'); if (s) s.hidden = !loadNote;
    return;
  }
  syncRoute();
  if (!S.wallId) renderWalls(); else renderEditor();
}
hooks.render = render;

// ---------- walls list ----------
function thumb(w, i) {
  const { W, H, svg } = (() => { const d = drawWall(w, { photos: store.photos, photoUrl, sel: new Set(), mode: 'thumb', scale: 1, idp: 't' + i }); return { W: d.W, H: d.H, svg: d.svg }; })();
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', `-2 -2 ${W + 4} ${H + 4}`);
  el.setAttribute('class', 'thumb');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = svg;
  return el;
}

function wallMenu(w) {
  openSheet(w.name, (b, close) => {
    b.append(h('div', { class: 'menu' },
      h('button', { type: 'button', onclick: () => { close(); go('#w-' + w.id); } }, 'Open'),
      h('button', { type: 'button', onclick: () => { close(); openSetup(w); } }, 'Name and measurements'),
      h('button', { type: 'button', onclick: () => { close(); const c = { ...structuredClone(w), id: uid(), name: w.name + ' (copy)' }; saveWall(c); render(); toast('Wall copied'); } }, 'Make a copy'),
      h('button', { type: 'button', class: 'danger', onclick: () => { close(); confirmIn('Delete this wall?', `“${w.name}” and everything on it will be removed. This can’t be undone.`, 'Delete wall', async () => { await deleteWall(w.id); render(); }); } }, 'Delete')));
  });
}

function renderWalls() {
  screen = 'walls';
  app.innerHTML = '';
  const walls = [...store.walls.values()].sort((a, b) => (a.room || '').localeCompare(b.room || '') || a.name.localeCompare(b.name));
  const add = (kind) => openSetup(null, { kind, onDone: (w) => go('#w-' + w.id) });
  const head = h('claude-header', { class: 'top' }, h('h1', {}, 'Wall planner'), h('div', { class: 'grow' }), btn('list', 'Shopping list', () => hooks.openShopping?.(null), { class: 'ghosty' }));
  const body = h('main', { class: 'walls' });
  if (!walls.length) {
    body.append(h('section', { class: 'empty' },
      h('h2', {}, 'Start with one wall'),
      h('p', {}, 'Measure it with a tape measure, then try frames, prints and your own photos on it at real size. You get a shopping list and a map of where every nail goes.'),
      h('div', { class: 'choices' },
        h('button', { type: 'button', class: 'choice', onclick: () => add('flat'), html: `${icon('wall')}<b>A flat wall</b><span>Living room, bedroom, hallway</span>` }),
        h('button', { type: 'button', class: 'choice', onclick: () => add('stairs'), html: `${icon('stairs')}<b>A staircase wall</b><span>The wall beside the steps</span>` }))));
  } else {
    const groups = new Map();
    for (const w of walls) { const k = w.room || 'Other walls'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(w); }
    let i = 0;
    for (const [room, list] of groups) {
      const grid = h('div', { class: 'cards' });
      for (const w of list) {
        const { width, height } = wallSize(w);
        const n = w.pieces.length;
        grid.append(h('div', { class: 'card' },
          h('button', { type: 'button', class: 'open', onclick: () => go('#w-' + w.id), 'aria-label': `Open ${w.name}` }, thumb(w, i++),
            h('span', { class: 'meta' }, h('b', {}, w.name), h('small', {}, `${w.kind === 'stairs' ? `${w.stairs.steps} steps · ` : ''}${fmtIn(width)} × ${fmtIn(height)} · ${n} piece${n === 1 ? '' : 's'}`))),
          btn('more', '', () => wallMenu(w), { aria: `More for ${w.name}`, hideLabel: true, class: 'sm' })));
      }
      body.append(h('section', {}, h('h2', { class: 'roomname' }, room), grid));
    }
    body.append(h('div', { class: 'row adds' },
      h('button', { type: 'button', class: 'b', onclick: () => add('flat'), html: `${icon('plus')}<span>Flat wall</span>` }),
      h('button', { type: 'button', class: 'b ghost', onclick: () => add('stairs'), html: `${icon('stairs')}<span>Staircase wall</span>` })));
  }
  app.append(head, banner() || '', body);
}

// ---------- editor ----------
function moreMenu(w) {
  openSheet('This wall', (b, close) => {
    const item = (label, fn, cls) => h('button', { type: 'button', class: cls || '', onclick: () => { close(); fn(); } }, label);
    b.append(h('div', { class: 'menu' },
      item('Measurements', () => openSetup(w)),
      item(w.photo ? 'Line up my photo again' : 'Add a photo of this wall', () => hooks.openAlign?.()),
      item('Nail map: where each nail goes', () => hooks.openNails?.()),
      item('Shopping list for this wall', () => hooks.openShopping?.(w.id)),
      item('Shopping list for all walls', () => hooks.openShopping?.(null)),
      w.photo ? item(S.showPhoto ? 'Hide my photo behind the wall' : 'Show my photo behind the wall', () => { S.showPhoto = !S.showPhoto; render(); }) : '',
      item(S.snap ? 'Turn snapping off' : 'Turn snapping on', () => { S.snap = !S.snap; toast(S.snap ? 'Snapping on' : 'Snapping off'); render(); }),
      item('Fit the wall to the screen', () => resetView()),
      item('Delete this wall', () => confirmIn('Delete this wall?', `“${w.name}” and everything on it will be removed. This can’t be undone.`, 'Delete wall', async () => { await deleteWall(w.id); go('#walls'); }), 'danger')));
  });
}

function renderEditor() {
  const w = curWall();
  const key = 'editor:' + w.id;
  if (screen !== key) {
    screen = key;
    app.innerHTML = '';
    app.append(
      h('claude-header', { class: 'top ed' },
        btn('back', '', () => go('#walls'), { aria: 'All walls', hideLabel: true, class: 'sm' }),
        h('button', { type: 'button', class: 'title', id: 'wname', onclick: () => openSetup(curWall()) }),
        h('div', { class: 'seg view', id: 'viewseg' },
          h('button', { type: 'button', 'data-v': 'flat', onclick: () => { S.view = 'flat'; render(); } }, 'Flat'),
          h('button', { type: 'button', 'data-v': 'room', onclick: () => { if (!curWall().photo) { hooks.openAlign?.(true); return; } S.view = 'room'; S.sel = new Set(); render(); } }, 'Room')),
        btn('undo', '', () => doUndo(false), { aria: 'Undo', hideLabel: true, class: 'sm', attrs: { id: 'bundo' } }),
        btn('redo', '', () => doUndo(true), { aria: 'Redo', hideLabel: true, class: 'sm', attrs: { id: 'bredo' } }),
        btn('more', '', () => moreMenu(curWall()), { aria: 'More', hideLabel: true, class: 'sm' })),
      h('div', { id: 'banner' }),
      h('main', { id: 'stage' }, ),
      h('div', { class: 'zoom' }, btn('plus', '', () => zoomBy(1 / 1.4), { aria: 'Zoom in', hideLabel: true, class: 'sm' }), btn('minus', '', () => zoomBy(1.4), { aria: 'Zoom out', hideLabel: true, class: 'sm' })),
      h('footer', { id: 'bar' }),
    );
  }
  document.getElementById('wname').textContent = w.name;
  document.querySelectorAll('#viewseg button').forEach((x) => x.classList.toggle('on', x.dataset.v === S.view));
  document.getElementById('bundo').disabled = !canUndo(w.id);
  document.getElementById('bredo').disabled = !canRedo(w.id);
  const bn = document.getElementById('banner'); bn.innerHTML = ''; const bb = banner(); if (bb) bn.append(bb);
  const stage = document.getElementById('stage');
  app.querySelector('.zoom').hidden = S.view !== 'flat';
  if (S.view === 'room' && w.photo && hooks.renderRoom) hooks.renderRoom(stage);
  else { S.view = 'flat'; mountFlat(stage); renderCanvas(); }
  renderBar(document.getElementById('bar'));
}

// ---------- boot ----------
addEventListener('hashchange', render);
addEventListener('resize', () => { if (S.wallId) render(); });
addEventListener('keydown', onKey);
addEventListener('wp-error', (e) => toast(e.detail));

async function boot() {
  render();
  const slow = setTimeout(() => { loadNote = true; render(); }, 10000);
  await Promise.allSettled(['./library.js', './details.js', './align.js', './room.js', './lists.js', './claude.js', './shop.js'].map((m) => import(m).catch((e) => console.warn('module', m, e))));
  await initStore(() => { if (S.ready) render(); }, () => S.dragging);
  clearTimeout(slow);
  S.ready = true;
  render();
}
boot();
