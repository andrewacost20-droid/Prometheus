// Shop: search stores through the viewer's Shopping by Supraise connector and put a listing on the wall.
import { S, hooks } from './ctx.js';
import { h, openSheet, toast, field } from './ui.js';
import { parseListingSize } from './listing.js';
import { parseInches, fmtIn } from './units.js';
import { addPiece, curWall, selPieces } from './act.js';

const SERVER = 'Shopping by Supraise';
let mcpP = null;
const mcp = () => (mcpP ||= (window.claude?.use ? window.claude.use('mcp').catch(() => null) : Promise.resolve(null)));
let lastQuery = '';
let lastResults = [];

const https = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : '');
function priceText(p) {
  const pr = p?.offers?.[0]?.price;
  if (pr == null) return '';
  if (typeof pr === 'object') { const a = Number(pr.amount); return Number.isFinite(a) ? `${pr.currency && pr.currency !== 'USD' ? pr.currency + ' ' : '$'}${a.toFixed(2)}` : ''; }
  return typeof pr === 'number' ? `$${pr.toFixed(2)}` : String(pr).slice(0, 20);
}
const sellerText = (p) => String(p?.offers?.[0]?.seller || '').replace(/\.com$/, '').replace(/^./, (c) => c.toUpperCase()).slice(0, 40);

function errorText(e) {
  switch (e?.code) {
    case 'server_not_connected': case 'needs_reauth': return 'Connect Shopping by Supraise in claude.ai Settings → Connectors, then try again.';
    case 'not_in_manifest': return 'Store search isn’t allowed for this page.';
    case 'server_unavailable': return 'The store search didn’t answer. Try again in a moment.';
    case 'rate_limited': return 'Too many searches at once. Wait a minute and try again.';
    default: return 'The store search didn’t work this time. Try again, or search a store yourself and paste the picture.';
  }
}

function specLines(payload) {
  const out = [];
  const add = (v) => { if (typeof v === 'string') out.push(v); };
  const sp = payload?.specs ?? payload?.product?.specs;
  if (Array.isArray(sp)) sp.forEach((s) => (typeof s === 'string' ? add(s) : s && add(`${s.name ?? s.key ?? ''}: ${s.value ?? ''}`)));
  else if (sp && typeof sp === 'object') for (const [k, v] of Object.entries(sp)) add(`${k}: ${v}`);
  const opts = payload?.options ?? payload?.product?.options;
  const sizes = [];
  if (Array.isArray(opts)) for (const o of opts) if (/size|dimension/i.test(o?.name || '')) for (const v of o.values || o.labels || []) sizes.push(typeof v === 'string' ? v : v?.label || v?.value || '');
  return { specs: out, sizes: sizes.filter(Boolean).slice(0, 30) };
}

function putOnWall(p, size) {
  const w = curWall();
  if (!w) return;
  const props = { kind: 'print', w: size.w, h: size.h, label: String(p.title || 'Print').slice(0, 80), store: sellerText(p), price: priceText(p), link: https(p.product_url), sizeFromListing: true };
  const target = S.sel.size === 1 ? selPieces(w)[0] : null;
  if (target) { props.cx = target.cx + target.w / 2 + size.w / 2 + 3; props.cy = target.cy; }
  addPiece(props);
  hooks.closeSheet?.();
  toast('On the wall. To see the real print, open the store, copy its picture, then tap Paste.');
}

function card(p) {
  let size = parseListingSize(p.title || '');
  const sizeEl = h('span', {});
  const acts = h('div', { class: 'acts' });
  const draw = () => {
    sizeEl.textContent = size ? `${fmtIn(size.w)} × ${fmtIn(size.h)} (from the listing)` : 'Size not in the title';
    acts.innerHTML = '';
    if (size) acts.append(h('button', { type: 'button', class: 'b sm', onclick: () => putOnWall(p, size) }, 'Put on wall'));
    else {
      acts.append(h('button', { type: 'button', class: 'b sm', onclick: async (e) => {
        e.currentTarget.disabled = true;
        try {
          const m = await mcp();
          const r = await m.callTool(SERVER, 'get_product', { id: String(p.id) });
          const { specs, sizes } = specLines(r.payload);
          size = parseListingSize(p.title || '', specs);
          if (!size && sizes.length) {
            const sel = h('select', { 'aria-label': 'Size' }, h('option', { value: '' }, 'Pick a size'), ...sizes.map((s) => h('option', { value: s }, s)));
            sel.addEventListener('change', () => { size = parseListingSize(sel.value); if (!size) toast('That size couldn’t be read. Enter it below.'); draw(); });
            acts.prepend(field('Sizes offered', sel));
          }
          if (!size && !sizes.length) toast('The listing doesn’t say the size. Enter it below.');
        } catch (err) { toast(errorText(err)); }
        draw();
        if (!size) manual();
      } }, 'Check size'));
    }
    const link = https(p.product_url);
    if (link) acts.append(h('a', { class: 'b ghost sm', href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Open'));
  };
  const manual = () => {
    const wv = h('input', { inputmode: 'decimal', placeholder: 'width', 'aria-label': 'Width' }), hv = h('input', { inputmode: 'decimal', placeholder: 'height', 'aria-label': 'Height' });
    acts.append(h('div', { class: 'row' }, field('W', wv), field('H', hv), h('button', { type: 'button', class: 'b sm', onclick: () => {
      const x = parseInches(wv.value), y = parseInches(hv.value);
      if (!x || !y || x < 2 || y < 2 || x > 120 || y > 120) { toast('Enter a width and height between 2" and 120"'); return; }
      putOnWall(p, { w: x, h: y });
    } }, 'Put on wall')));
  };
  draw();
  return h('div', { class: 'result' },
    h('b', {}, String(p.title || 'Untitled').slice(0, 160)),
    h('span', { class: 'meta' }, [sellerText(p), priceText(p)].filter(Boolean).join(' · ')),
    h('span', { class: 'meta' }, sizeEl), acts);
}

export async function openShop() {
  const m = await mcp();
  openSheet('Shop for art', (b) => {
    if (!m) {
      b.append(h('p', {}, 'Store search works when this page is opened in Claude with the Shopping by Supraise connector.'),
        h('p', { class: 'hint' }, 'You can still add any print: search a store yourself, add a Print at its size, then copy its picture and tap Paste.'));
      return;
    }
    const w = curWall();
    const q = h('input', { type: 'search', value: lastQuery || (w ? 'framed wall art print 24x36' : ''), placeholder: 'e.g. abstract canvas 24x36 blue', enterkeyhint: 'search', 'aria-label': 'What to search for' });
    const out = h('div', { class: 'results' });
    const status = h('p', { class: 'hint', role: 'status' });
    let busy = false;
    const go = async () => {
      const query = q.value.trim().slice(0, 200);
      if (!query || busy) return;
      busy = true; lastQuery = query;
      status.textContent = 'Searching Amazon, Walmart, Target and more…';
      out.innerHTML = '';
      try {
        const r = await m.callTool(SERVER, 'search_catalog', { query, limit: 12 });
        const list = Array.isArray(r?.payload?.products) ? r.payload.products : [];
        lastResults = list;
        status.textContent = list.length ? `${list.length} results. Prices include Supraise’s service fee; buying happens on their page.` : 'Nothing found. Try other words.';
        for (const p of list) out.append(card(p));
      } catch (e) { status.textContent = errorText(e); }
      busy = false;
    };
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    b.append(
      h('div', { class: 'row' }, field('Search stores', q), h('button', { type: 'button', class: 'b', onclick: go }, 'Search')),
      h('p', { class: 'hint' }, 'Put the size in your search, like 16x20 or 24x36. Sizes come from the listing, so check them before buying.'),
      status, out);
    if (lastResults.length && lastQuery) { status.textContent = `Results for “${lastQuery}”`; for (const p of lastResults) out.append(card(p)); }
  }, { wide: true });
}

hooks.openShop = openShop;
