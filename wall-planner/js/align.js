// Lining up a photo of the wall: four points with known wall positions, dragged onto the photo.
import { S, hooks } from './ctx.js';
import { h, openSheet, toast, field } from './ui.js';
import { store, savePhoto, deletePhoto, pushUndo, saveWall } from './store.js';
import { photoUrl, photoBlob, warpToRect, storeImage, decode } from './images.js';
import { homography, mulH } from './geometry.js';
import { stairGeom } from './stairs.js';
import { wallShape, esc } from './draw.js';
import { parseInches, fmtIn } from './units.js';
import { curWall } from './act.js';
import { addImage } from './library.js';
import { uid } from './model.js';

// Wall inches -> normalized photo coordinates (0..1), or null.
export function wallToPhoto(wall) {
  const ph = wall?.photo;
  if (!ph?.pts || !ph?.wpts) return null;
  return homography(ph.wpts.map(([x, y]) => ({ x, y })), ph.pts.map(([x, y]) => ({ x, y })));
}

const CORNERS = ['Bottom left corner of the wall', 'Bottom right corner', 'Top right corner', 'Top left corner'];
const LINE = ['Front edge of the first step', 'Front edge of the top step', 'Ceiling above the top step', 'Ceiling above the first step'];

function defaultTape(w) {
  if (w.kind === 'stairs') {
    const n = w.stairs.steps, a = Math.min(2, n), b = Math.max(1, n - 1);
    return [{ step: a, along: 0, up: 30 }, { step: b, along: 0, up: 30 }, { step: b, along: 0, up: 70 }, { step: a, along: 0, up: 70 }];
  }
  const W = w.width;
  return [{ x: Math.round(W * 0.2), y: 30 }, { x: Math.round(W * 0.8), y: 30 }, { x: Math.round(W * 0.8), y: 70 }, { x: Math.round(W * 0.2), y: 70 }];
}

function wallPoints(w, method, tape) {
  const { W, H } = wallShape(w);
  if (method === 'corners') return [[0, 0], [W, 0], [W, H], [0, H]];
  const g = w.kind === 'stairs' ? stairGeom(w.stairs) : null;
  if (method === 'line') {
    const a = g.nosings[0], b = g.nosings[g.nosings.length - 1];
    return [[a.x, a.y], [b.x, b.y], [b.x, g.topLevel + w.stairs.ceilTop], [a.x, w.stairs.ceilBottom]];
  }
  if (g) return tape.map((t) => { const nz = g.nosings[t.step - 1]; return [nz.x + t.along, nz.y + t.up]; });
  return tape.map((t) => [t.x, t.y]);
}

function quadOk(wp, pts) {
  const H = homography(wp.map(([x, y]) => ({ x, y })), pts.map(([x, y]) => ({ x, y })));
  if (!H.every(Number.isFinite)) return false;
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (Math.hypot(wp[i][0] - wp[j][0], wp[i][1] - wp[j][1]) < 6) return false;
  return true;
}

async function straighten(wallId, photoId) {
  const w = store.walls.get(wallId), ph = store.photos.get(photoId);
  const Hwn = wallToPhoto(w);
  if (!w || !ph || !Hwn) return;
  const blob = await photoBlob(ph);
  if (!blob) return;
  const img = await decode(blob);
  const iw = img.width, ih = img.height;
  img.close?.();
  const { W, H } = wallShape(w);
  const outW = Math.round(Math.min(1600, W * 8)), outH = Math.max(1, Math.round((outW * H) / W));
  const L = [W / outW, 0, 0, 0, -H / outH, H, 0, 0, 1];
  const Hinv = mulH([iw, 0, 0, 0, ih, 0, 0, 0, 1], mulH(Hwn, L));
  const sb = await warpToRect(blob, null, outW, outH, Hinv);
  const sid = uid();
  const { assetId } = await storeImage(sid, sb);
  await savePhoto({ id: sid, assetId, name: 'Straightened photo', pxW: outW, pxH: outH, kind: 'straight', addedAt: Date.now() });
  const cur = store.walls.get(wallId);
  if (!cur?.photo || cur.photo.photoId !== photoId) { deletePhoto(sid); return; }
  const old = cur.photo.straightId;
  cur.photo = { ...cur.photo, straightId: sid };
  saveWall(cur);
  if (old && old !== sid) deletePhoto(old);
  hooks.render();
}

// The straightened photo behind the flat wall, clipped to the wall's outline.
hooks.flatBg = (w) => {
  const ph = w.photo?.straightId && store.photos.get(w.photo.straightId);
  if (!ph || !S.showPhoto) return '';
  const url = photoUrl(ph);
  if (!url) return '';
  const { W, H, top } = wallShape(w);
  const poly = [[0, 0], [W, 0], ...top.slice().reverse().map((p) => [p.x, p.y])].map(([x, y]) => `${+x.toFixed(2)},${+(H - y).toFixed(2)}`).join(' ');
  return `<clipPath id="fbgc"><polygon points="${poly}"/></clipPath><image href="${esc(url)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" opacity="0.35" clip-path="url(#fbgc)" pointer-events="none"/>`;
};

export function openAlign(fromToggle) {
  const w0 = curWall();
  if (!w0) return;
  const st = {
    photoId: w0.photo?.photoId || null,
    method: w0.photo?.method || (w0.kind === 'stairs' ? 'tape' : 'corners'),
    pts: w0.photo?.pts ? w0.photo.pts.map((p) => [...p]) : [[0.15, 0.85], [0.85, 0.85], [0.85, 0.15], [0.15, 0.15]],
    tape: w0.photo?.tape ? structuredClone(w0.photo.tape) : defaultTape(w0),
  };
  openSheet(w0.photo ? 'Line up your photo' : 'See it in your room', (b, close) => {
    const draw = () => {
      b.innerHTML = '';
      const w = curWall();
      if (!w) return;
      const photo = st.photoId && store.photos.get(st.photoId);
      const pick = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
        const f = pick.files[0]; pick.value = '';
        if (!f) return;
        try { const p = await addImage(f, 'room', w.name + ' photo'); st.photoId = p.id; draw(); } catch (e) { toast(e.message); }
      } });
      if (!photo) {
        if (fromToggle) b.append(h('p', {}, 'To see the frames in your real room, add a photo of this wall first.'));
        b.append(
          h('ol', { class: 'how' },
            h('li', {}, 'Stand back and take a photo of the wall. Straight on is best, but an angle works.'),
            h('li', {}, w.kind === 'stairs' ? 'Before you take it, stick 4 small pieces of painter’s tape on the wall, spread out, and measure where each one is: which step it’s above, how far right of that step’s front edge, and how high above it.' : 'Get the wall’s 4 corners in the photo. If a corner is hidden, stick 4 pieces of painter’s tape on the wall instead and measure where each one is.'),
            h('li', {}, 'Then drag 4 dots onto those spots in the photo.')),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'b', onclick: () => pick.click() }, 'Choose a photo'), pick));
        const others = [...store.photos.values()].filter((p) => p.kind === 'room');
        if (others.length) {
          b.append(h('p', { class: 'hint' }, 'Or use a room photo you already added (one photo can show two walls):'));
          const tiles = h('div', { class: 'tiles' });
          for (const p of others) tiles.append(h('button', { type: 'button', class: 'tile', 'aria-label': p.name, onclick: () => { st.photoId = p.id; draw(); } }, h('img', { src: photoUrl(p), alt: '' })));
          b.append(tiles);
        }
        return;
      }
      const g = w.kind === 'stairs' ? stairGeom(w.stairs) : null;
      const methods = w.kind === 'stairs' ? [['tape', 'Painter’s tape marks'], ...(g.ceilingMeasured ? [['line', 'Step edges and ceiling']] : [])] : [['corners', 'Wall corners'], ['tape', 'Painter’s tape marks']];
      if (!methods.some(([k]) => k === st.method)) st.method = methods[0][0];
      const seg = h('div', { class: 'seg' }, ...methods.map(([k, t]) => h('button', { type: 'button', class: k === st.method ? 'on' : '', onclick: () => { st.method = k; draw(); } }, t)));
      const err = h('p', { class: 'err', role: 'alert' });
      const list = h('div', { class: 'feats' });
      const labels = st.method === 'corners' ? CORNERS : st.method === 'line' ? LINE : null;
      for (let i = 0; i < 4; i++) {
        if (labels) { list.append(h('p', {}, h('b', {}, `${i + 1}  `), labels[i])); continue; }
        const t = st.tape[i];
        const inp = (key, label, int) => {
          const el = h('input', { inputmode: int ? 'numeric' : 'decimal', value: int ? String(t[key]) : fmtIn(t[key]), 'aria-label': `Mark ${i + 1}: ${label}` });
          el.addEventListener('change', () => {
            const v = int ? Number(el.value) : (el.value.trim() === '0' ? 0 : el.value.trim().startsWith('-') ? -parseInches(el.value.trim().slice(1)) : parseInches(el.value));
            if (v == null || Number.isNaN(v) || (int && (!Number.isInteger(v) || v < 1 || v > w.stairs.steps))) { err.textContent = int ? `Step must be 1 to ${w.stairs.steps}` : 'Enter a length like 30 or 2\' 6"'; return; }
            err.textContent = ''; t[key] = v;
          });
          return field(label, el);
        };
        list.append(h('div', { class: 'feat' }, h('b', {}, `Mark ${i + 1}`), ...(g
          ? [inp('step', 'Above step', true), inp('along', 'Right of its front edge (− for left)'), inp('up', 'Up from its front edge')]
          : [inp('x', 'From the left corner'), inp('y', 'Up from the floor')])));
      }
      // The photo with four draggable dots.
      const fig = h('div', { class: 'align' });
      const img = h('img', { src: photoUrl(photo), alt: 'Your photo of the wall' });
      fig.append(img);
      const ov = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      fig.append(ov);
      const paint = () => {
        const iw = img.naturalWidth || photo.pxW, ih = img.naturalHeight || photo.pxH, r = Math.max(iw, ih) * 0.022;
        ov.setAttribute('viewBox', `0 0 ${iw} ${ih}`);
        ov.setAttribute('preserveAspectRatio', 'none');
        const P = st.pts.map(([u, v]) => [u * iw, v * ih]);
        ov.innerHTML = `<polygon points="${P.map((p) => p.join(',')).join(' ')}" fill="rgba(245,183,0,.12)" stroke="#f5b700" stroke-width="${r / 6}"/>` + P.map(([x, y], i) => `<g class="pt" data-i="${i}"><circle cx="${x}" cy="${y}" r="${r * 1.6}" fill="transparent"/><circle cx="${x}" cy="${y}" r="${r}" fill="rgba(37,99,235,.35)" stroke="#fff" stroke-width="${r / 5}"/><path d="M${x - r * 0.6} ${y}h${r * 1.2}M${x} ${y - r * 0.6}v${r * 1.2}" stroke="#fff" stroke-width="${r / 8}"/><text x="${x + r * 1.3}" y="${y - r * 1.1}" font-size="${r * 1.4}" font-weight="800" fill="#fff" stroke="#000" stroke-width="${r / 10}" paint-order="stroke">${i + 1}</text></g>`).join('');
      };
      img.addEventListener('load', paint);
      paint();
      let drag = null;
      ov.addEventListener('pointerdown', (e) => {
        const el = e.target.closest('.pt');
        if (!el) return;
        e.preventDefault();
        ov.setPointerCapture(e.pointerId);
        drag = +el.dataset.i;
      });
      ov.addEventListener('pointermove', (e) => {
        if (drag == null) return;
        const r = fig.getBoundingClientRect();
        st.pts[drag] = [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))];
        paint();
      });
      const end = () => { drag = null; };
      ov.addEventListener('pointerup', end); ov.addEventListener('pointercancel', end);
      b.append(
        field('Line it up with', seg),
        h('p', { class: 'hint' }, labels ? 'Drag each numbered dot onto the matching spot in your photo.' : 'Measure where each piece of tape is, enter it below, then drag each numbered dot onto that piece of tape in the photo.'),
        list, err, fig,
        h('div', { class: 'row end sticky' },
          h('button', { type: 'button', class: 'b ghost', onclick: () => { st.photoId = null; draw(); } }, 'Different photo'),
          w.photo ? h('button', { type: 'button', class: 'b ghost', onclick: () => { pushUndo(w); const old = w.photo; w.photo = null; saveWall(w); if (old.straightId) deletePhoto(old.straightId); S.view = 'flat'; close(); } }, 'Remove photo') : null,
          h('button', { type: 'button', class: 'b', onclick: () => {
            const wp = wallPoints(w, st.method, st.tape);
            if (!quadOk(wp, st.pts)) { err.textContent = 'These 4 spots are too close together or in a line. Spread them out over the wall.'; return; }
            pushUndo(w);
            const same = w.photo?.photoId === st.photoId;
            w.photo = { photoId: st.photoId, pts: st.pts, wpts: wp, method: st.method, tape: st.tape, straightId: same ? w.photo.straightId : null };
            saveWall(w);
            S.view = 'room'; S.sel = new Set();
            close();
            toast('Making the flat view’s photo…');
            straighten(w.id, st.photoId).catch(() => toast('The photo behind the flat wall couldn’t be made, but the room view works.'));
          } }, 'See it in my room')));
    };
    draw();
  }, { wide: true });
}

hooks.openAlign = openAlign;
