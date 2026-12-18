// "In my room": the wall drawn onto your photo, in perspective. Editing works the same as flat.
import { S, hooks } from './ctx.js';
import { store } from './store.js';
import { photoUrl } from './images.js';
import { applyH, invertH, mulH, cssMatrix3d } from './geometry.js';
import { drawWall, wallShape } from './draw.js';
import { curWall } from './act.js';
import { bindCanvas, renderCanvas } from './editor.js';
import { wallToPhoto } from './align.js';

const lay = { ox: 0, oy: 0, dw: 1, dh: 1, Hwn: null, Hinv: null };
let root = null;

const roomMap = {
  toWall(cx, cy) { const r = root.getBoundingClientRect(); return applyH(lay.Hinv, { x: (cx - r.left - lay.ox) / lay.dw, y: (cy - r.top - lay.oy) / lay.dh }); },
  toClient(x, y) { const r = root.getBoundingClientRect(), p = applyH(lay.Hwn, { x, y }); return { x: r.left + lay.ox + p.x * lay.dw, y: r.top + lay.oy + p.y * lay.dh }; },
  pxPerIn() {
    const w = curWall(); if (!w) return 1;
    const { W, H } = wallShape(w), a = roomMap.toClient(W / 2, H / 2), b = roomMap.toClient(W / 2 + 1, H / 2);
    return Math.hypot(b.x - a.x, b.y - a.y) || 1;
  },
};

// Plane px -> stage px for one wall: T (normalized photo -> stage) · Hwn (wall -> photo) · L (plane px -> wall inches).
export function planeMatrix(Hwn, W, H, k, layout) {
  const L = [1 / k, 0, 0, 0, -1 / k, H, 0, 0, 1];
  const T = [layout.dw, 0, layout.ox, 0, layout.dh, layout.oy, 0, 0, 1];
  let M = mulH(T, mulH(Hwn, L));
  const wc = M[6] * (W * k) / 2 + M[7] * (H * k) / 2 + M[8];
  if (wc < 0) M = M.map((v) => -v);
  return M;
}

function renderRoom(stage) {
  const w = curWall();
  const ph = w?.photo && store.photos.get(w.photo.photoId);
  const Hwn = wallToPhoto(w);
  if (!ph || !Hwn) { S.view = 'flat'; hooks.toast('The photo for this wall is missing. Add it again from the menu.'); hooks.render(); return; }
  root = stage.querySelector('.room');
  if (!root || root.dataset.photo !== ph.id) {
    stage.innerHTML = '';
    root = document.createElement('div');
    root.className = 'room';
    root.dataset.photo = ph.id;
    root.innerHTML = '<div class="photo"><img alt="Your photo of the room"></div><div class="planes"></div><div class="live" hidden></div>';
    root.querySelector('img').src = photoUrl(ph);
    stage.append(root);
  }
  const sr = stage.getBoundingClientRect(), ar = ph.pxW / ph.pxH;
  lay.dw = Math.min(sr.width, sr.height * ar); lay.dh = lay.dw / ar;
  lay.ox = (sr.width - lay.dw) / 2; lay.oy = (sr.height - lay.dh) / 2;
  lay.Hwn = Hwn; lay.Hinv = invertH(Hwn);
  Object.assign(root.querySelector('.photo').style, { left: lay.ox + 'px', top: lay.oy + 'px', width: lay.dw + 'px', height: lay.dh + 'px' });

  // Every wall lined up with this photo; the one being edited on top.
  const walls = [...store.walls.values()].filter((x) => x.photo?.photoId === ph.id && x.id !== w.id).concat([w]);
  const planes = root.querySelector('.planes');
  const k = Math.max(2, Math.min(12, roomMap.pxPerIn() * 1.5));
  const keep = new Set();
  let mine = null;
  walls.forEach((x, i) => {
    const Hx = x.id === w.id ? Hwn : wallToPhoto(x);
    if (!Hx) return;
    const { W, H } = wallShape(x);
    // Reuse the plane element so a drag in progress keeps its pointer.
    let plane = planes.querySelector(`[data-wall="${CSS.escape(x.id)}"]`);
    if (!plane) {
      plane = document.createElement('div');
      plane.className = 'plane';
      plane.dataset.wall = x.id;
      plane.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    }
    if (!plane.parentNode) planes.append(plane);
    plane.style.zIndex = x.id === w.id ? '2' : '1';
    keep.add(plane);
    const svg = plane.firstChild;
    plane.style.width = W * k + 'px'; plane.style.height = H * k + 'px';
    plane.style.transform = cssMatrix3d(planeMatrix(Hx, W, H, k, lay));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', W * k); svg.setAttribute('height', H * k);
    svg.setAttribute('class', 'cv');
    if (x.id === w.id) { mine = svg; plane.style.pointerEvents = ''; }
    else { plane.style.pointerEvents = 'none'; svg.innerHTML = drawWall(x, { photos: store.photos, photoUrl, sel: new Set(), mode: 'room', scale: k, idp: 'r' + i }).svg; }
  });
  for (const el of [...planes.children]) if (!keep.has(el)) el.remove();
  bindCanvas(root, mine, root.querySelector('.live'), 'room', roomMap);
  renderCanvas();
}

hooks.renderRoom = renderRoom;
