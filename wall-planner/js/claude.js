// Ask Claude: changes in plain words, layout ideas, which photos go together, and finding prints online.
import { S, hooks } from './ctx.js';
import { h, openSheet, toast, field } from './ui.js';
import { store } from './store.js';
import { wallContext, applyOps } from './ops.js';
import { drawWall } from './draw.js';
import { photoUrl, photoBlob, decode } from './images.js';
import { outerSize } from './model.js';
import { fmtIn } from './units.js';
import { curWall, edit, photosById, addPiece, sizePiece } from './act.js';

let sample = null, lim = null, off = false;
(window.claude?.use ? window.claude.use('sample') : Promise.resolve(null)).then(async (s) => {
  sample = s;
  if (s) { try { lim = await s.limits(); } catch { lim = null; } }
  hooks.render();
}).catch(() => {});

hooks.claudeReady = () => !!sample && !off;

const RULES = `Units are inches. The wall's origin is its bottom-left corner at floor level (for a staircase wall, the lower floor), x to the right, y up. Every piece is placed by its center (cx, cy) and its outside size (w, h), including any frame.
Hanging rules: the center of a single piece or of a group sits about EYE" up from the floor; on a staircase wall, EYE" above the stair line under it (stairs.stepLine lists the [x, y] front edge of each step). Art over furniture: bottom 6–10" above the furniture's top, and the group about 2/3 the furniture's width. Gallery gaps 2–3". Keep pieces on the wall and clear of doors, windows and switches.
Standard frame sizes (picture size, the frame adds about 1" per side): 5x7, 8x10, 11x14, 12x16, 16x20, 18x24, 20x24, 24x36.`;

const OPS = `Changes are a list "ops". Each op is one of:
{"op":"add","kind":"frame","w":outside width,"h":outside height,"cx":..,"cy":..,"label":"short name","frame":{"size":[short side,long side],"color":"black"|"white"|"wood"|"metal","mat":[short,long] or null},"photoId":"id of one of the user's photos, optional"}
{"op":"add","kind":"print","w":..,"h":..,"cx":..,"cy":..,"label":"short name"}   (canvas or a print with no frame)
{"op":"move","id":"piece id","cx":..,"cy":..}
{"op":"resize","id":"piece id","w":..,"h":..}
{"op":"remove","id":"piece id"}`;

function context(w) {
  const photos = [...store.photos.values()].filter((p) => p.kind === 'photo');
  return JSON.stringify(wallContext(w, photos));
}

function errText(e) {
  if (e?.code === 'not_granted') { off = true; hooks.render(); return 'Claude isn’t available on this page.'; }
  if (e?.code === 'rate_limited') return 'Claude is busy. Wait a minute and try again.';
  return 'Claude couldn’t answer this time. Try again.';
}

// Frames Claude adds or resizes: keep the frame's picture size in step with the outside size.
function tidy(wall) {
  for (const p of wall.pieces) {
    if (!p.frame) continue;
    const o = outerSize(p.frame, p.landscape);
    if (Math.abs(o.w - p.w) > 0.01 || Math.abs(o.h - p.h) > 0.01) sizePiece(p, p.w, p.h);
  }
  return wall;
}

function apply(ops, reason) {
  let res;
  edit((w) => {
    res = applyOps(w, ops, photosById());
    tidy(res.wall);
    w.pieces = res.wall.pieces;
    S.sel = new Set();
  });
  const msg = res.applied ? `${reason ? reason + ' ' : ''}(${res.applied} change${res.applied === 1 ? '' : 's'}${res.skipped ? `, ${res.skipped} skipped` : ''})` : 'Claude’s answer had no changes that fit this wall.';
  toast(msg);
  return res;
}

function preview(w, ops, i) {
  const r = applyOps(w, ops, photosById());
  const d = drawWall(tidy(r.wall), { photos: store.photos, photoUrl, sel: new Set(), mode: 'thumb', scale: 1, idp: 'i' + i });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `-2 -2 ${d.W + 4} ${d.H + 4}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = d.svg;
  return svg;
}

async function thumbBlob(p) {
  const blob = await photoBlob(p);
  const img = await decode(blob);
  const s = Math.min(1, 512 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  img.close?.();
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
}

export function openClaude() {
  const w0 = curWall();
  if (!w0 || !sample) return;
  openSheet('Ask Claude', (b, close) => {
    const status = h('p', { class: 'hint', role: 'status' });
    const out = h('div', { class: 'results' });
    let busy = null;
    const run = async (label, fn) => {
      if (busy) return;
      busy = new AbortController();
      status.textContent = label;
      out.innerHTML = '';
      try { await fn(busy.signal); } catch (e) { if (e?.name !== 'AbortError') status.textContent = errText(e); }
      busy = null;
    };
    const eye = () => String(curWall()?.eyeLevel ?? 57);
    const rules = () => RULES.replaceAll('EYE', eye());

    const ask = h('textarea', { rows: 3, maxlength: 600, placeholder: 'Describe what to add or change, e.g. “a 24×36 ocean print over the couch” or “make the gaps 2 inches”', 'aria-label': 'What should Claude do?' });
    const doAsk = () => run('Claude is working on it…', async (signal) => {
      const text = ask.value.trim();
      if (!text) { status.textContent = 'Type what you’d like first.'; return; }
      const w = curWall();
      const r = await sample.json(`You help someone plan art on a wall in their home.\n${rules()}\n${OPS}\nThe wall right now (JSON): ${context(w)}\nTheir request: ${text}\nReply with JSON only: {"reason":"one short sentence saying what you did","ops":[...]}. If the request can't be done on this wall, return no ops and say why in reason.`, { signal, modelTier: 'default' });
      if (!r || !Array.isArray(r.ops)) { status.textContent = typeof r?.reason === 'string' ? r.reason.slice(0, 300) : 'Claude didn’t suggest any changes.'; return; }
      const res = apply(r.ops, typeof r.reason === 'string' ? r.reason.slice(0, 200) : '');
      status.textContent = res.applied ? 'Done. Undo puts it back.' : (typeof r.reason === 'string' ? r.reason.slice(0, 300) : '');
      if (res.applied) close();
    });

    const ideas = () => run('Claude is sketching 3 ideas…', async (signal) => {
      const w = curWall();
      const r = await sample.json(`You help someone plan art on a wall in their home.\n${rules()}\n${OPS}\nThe wall right now (JSON): ${context(w)}\nSuggest 3 different layouts for this wall (for example a grid, a loose gallery, one large piece; on a staircase, frames stepping up with the stairs). Each layout replaces the current pieces: start its ops by removing every existing piece, then add new ones. Where it fits, use the user's own photos (photoId) in frames.\nReply with JSON only: {"options":[{"name":"2-4 words","why":"one sentence","ops":[...]}]}`, { signal, modelTier: 'complex' });
      const opts = Array.isArray(r?.options) ? r.options.slice(0, 3) : [];
      if (!opts.length) { status.textContent = 'Claude didn’t come up with ideas this time. Try again.'; return; }
      status.textContent = 'Tap one to use it. Undo puts the wall back.';
      const grid = h('div', { class: 'ideas' });
      opts.forEach((o, i) => grid.append(h('button', { type: 'button', class: 'idea', onclick: () => { apply(o.ops || [], ''); close(); } }, preview(w, o.ops || [], i), h('b', {}, String(o.name || `Idea ${i + 1}`).slice(0, 40)), h('span', {}, String(o.why || '').slice(0, 200)))));
      out.append(grid);
    });

    const together = () => run('Claude is looking at your photos…', async (signal) => {
      const w = curWall();
      const max = Math.max(1, Math.min(lim?.images?.maxCount ?? 6, 12));
      const photos = [...store.photos.values()].filter((p) => p.kind === 'photo').sort((a, c) => (c.addedAt || 0) - (a.addedAt || 0)).slice(0, max);
      if (photos.length < 2) { status.textContent = 'Add at least 2 photos first (Photos in the toolbar).'; return; }
      const images = [];
      for (const p of photos) images.push(await thumbBlob(p));
      const r = await sample.json(`You help someone choose which of their photos to hang together on one wall.\n${rules()}\n${OPS}\nThe wall right now (JSON): ${context(w)}\nThe ${photos.length} attached images are their photos, in this order of photoId: ${JSON.stringify(photos.map((p) => p.id))}.\nPick the photos that look best together (similar colors or mood, or a story), and lay them out in matching frames on this wall. Remove existing empty frames you replace.\nReply with JSON only: {"reason":"one or two sentences on why these photos go together","ops":[...]}`, { signal, images, modelTier: 'complex' });
      if (!r || !Array.isArray(r.ops)) { status.textContent = 'Claude didn’t suggest a set this time. Try again.'; return; }
      const reason = typeof r.reason === 'string' ? r.reason.slice(0, 300) : '';
      status.textContent = reason;
      out.append(h('button', { type: 'button', class: 'idea', onclick: () => { apply(r.ops, ''); close(); } }, preview(w, r.ops, 9), h('b', {}, 'Use this set'), h('span', {}, 'Undo puts the wall back.')));
    });

    const style = h('input', { placeholder: 'e.g. abstract, blue and beige, 24x36', maxlength: 120, 'aria-label': 'What kind of print?' });
    const findPrints = () => run('Claude is searching the web for prints…', async (signal) => {
      const words = style.value.trim().replace(/[^\p{L}\p{N} ,x×."'-]/gu, ' ').slice(0, 120);
      if (!words) { status.textContent = 'Describe the kind of print first.'; return; }
      const r = await sample.json(`Find wall art prints for sale online matching: ${words}.\nPrefer shops that sell ready-to-hang prints or framed art (Etsy, Minted, Society6, Desenio, Juniper Print Shop, Target, IKEA and similar). Give the print's size in inches as listed.\nReply with JSON only: {"results":[{"title":"..","shop":"..","w":width in inches,"h":height in inches,"price":"$..","url":"https://.. product page"}]} with up to 8 results.`, { signal, webSearch: true, modelTier: 'default' });
      const list = Array.isArray(r?.results) ? r.results.slice(0, 8) : [];
      if (!list.length) { status.textContent = 'Nothing found. Try other words.'; return; }
      status.textContent = 'Sizes come from the shops’ pages, so check them before buying.';
      for (const x of list) {
        const okSize = Number.isFinite(x.w) && Number.isFinite(x.h) && x.w >= 2 && x.h >= 2 && x.w <= 120 && x.h <= 120;
        const url = typeof x.url === 'string' && /^https:\/\//i.test(x.url) ? x.url : '';
        out.append(h('div', { class: 'result' },
          h('b', {}, String(x.title || 'Print').slice(0, 120)),
          h('span', { class: 'meta' }, [String(x.shop || '').slice(0, 40), okSize ? `${fmtIn(x.w)} × ${fmtIn(x.h)}` : 'size not given', String(x.price || '').slice(0, 20)].filter(Boolean).join(' · ')),
          h('div', { class: 'acts' },
            okSize ? h('button', { type: 'button', class: 'b sm', onclick: () => { close(); addPiece({ kind: 'print', w: x.w, h: x.h, label: String(x.title || 'Print').slice(0, 80), store: String(x.shop || '').slice(0, 60), price: String(x.price || '').slice(0, 20), link: url, sizeFromListing: true }); toast('On the wall. Open the shop, copy the picture, then tap Paste to see it for real.'); } }, 'Put on wall') : null,
            url ? h('a', { class: 'b ghost sm', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Open') : null)));
      }
    });

    b.append(
      ask,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'b', onclick: doAsk }, 'Do it'), h('button', { type: 'button', class: 'b ghost', onclick: ideas }, 'Ideas for this wall')),
    );
    if (lim?.images && [...store.photos.values()].filter((p) => p.kind === 'photo').length >= 2) b.append(h('button', { type: 'button', class: 'b ghost', onclick: together }, 'Which of my photos go together?'));
    if (lim?.webSearch) b.append(h('h3', {}, 'Find prints online'), h('div', { class: 'row' }, field('What kind of print?', style), h('button', { type: 'button', class: 'b ghost', onclick: findPrints }, 'Search')));
    b.append(status, out);
  }, { wide: true, onClose: () => {} });
}

hooks.openClaude = openClaude;
