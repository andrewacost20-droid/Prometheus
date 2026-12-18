// Saving: the page's shared database when available, else this device.
import { restoreLocal } from './images.js';

const LS = 'wallplanner.v1';
const session = Math.random().toString(36).slice(2);
export const store = { mode: 'loading', walls: new Map(), photos: new Map(), error: '' };
let db = null;
let onChange = () => {};
const timers = new Map(), busy = new Map(), lastSent = new Map();
const deferred = new Map();
let isBusyUI = () => false;

const clone = (o) => JSON.parse(JSON.stringify(o));

function saveLocal() {
  try {
    localStorage.setItem(LS, JSON.stringify({ walls: [...store.walls.values()], photos: [...store.photos.values()] }));
  } catch { /* storage full or blocked: keep working in memory */ }
}

export async function initStore(changed, isDragging) {
  onChange = changed; isBusyUI = isDragging;
  if (window.claude?.use) {
    try { db = await window.claude.use('db'); } catch { db = null; }
  }
  if (!db) {
    store.mode = 'local';
    try {
      const d = JSON.parse(localStorage.getItem(LS) || 'null');
      for (const w of d?.walls || []) store.walls.set(w.id, w);
      for (const p of d?.photos || []) store.photos.set(p.id, p);
    } catch { /* corrupt local copy: start empty */ }
    await Promise.all([...store.photos.values()].filter((p) => !p.assetId).map((p) => restoreLocal(p.id)));
    return store;
  }
  store.mode = 'db';
  const apply = (map, kind) => (snap) => {
    for (const ch of snap.docChanges()) {
      const id = ch.doc.id;
      if (ch.type === 'removed') { map.delete(id); continue; }
      const data = clone(ch.doc.data());
      if (kind === 'walls') {
        if (data.by === session && (lastSent.get(id) || 0) >= (data.updatedAt || 0)) continue;
        if (isBusyUI() || timers.has(id)) { deferred.set(id, data); continue; }
      }
      map.set(id, data);
    }
    onChange();
  };
  await new Promise((resolve) => {
    let first = 2;
    const done = () => { if (--first === 0) resolve(); };
    const fail = (e) => { store.error = e?.message || 'The saved walls could not be reached.'; onChange(); };
    db.collection('walls').onSnapshot((s) => { apply(store.walls, 'walls')(s); if (!s.metadata.fromCache && first > 0) done(); }, (e) => { fail(e); done(); });
    db.collection('photos').onSnapshot((s) => { apply(store.photos, 'photos')(s); if (!s.metadata.fromCache && first > 0) done(); }, (e) => { fail(e); done(); });
  });
  return store;
}

export function applyDeferred() {
  if (!deferred.size) return;
  for (const [id, w] of deferred) if (!timers.has(id)) store.walls.set(id, w);
  deferred.clear();
  onChange();
}

async function flush(id) {
  timers.delete(id);
  const w = store.walls.get(id);
  if (!w) return;
  if (store.mode !== 'db') { saveLocal(); return; }
  if (busy.get(id)) { busy.set(id, 'again'); return; }
  busy.set(id, true);
  try {
    lastSent.set(id, w.updatedAt);
    await db.doc('walls/' + id).set(clone(w));
  } catch (e) {
    window.dispatchEvent(new CustomEvent('wp-error', { detail: e?.code === 'quota_exceeded' ? 'Storage is full, so this change wasn’t saved.' : 'This change couldn’t be saved. Check your connection.' }));
  }
  const again = busy.get(id) === 'again';
  busy.delete(id);
  if (again) flush(id);
}

export function saveWall(w) {
  w.updatedAt = Date.now(); w.by = session;
  store.walls.set(w.id, w);
  clearTimeout(timers.get(w.id));
  timers.set(w.id, setTimeout(() => flush(w.id), 600));
}

export function flushAll() { for (const id of [...timers.keys()]) { clearTimeout(timers.get(id)); flush(id); } }

export async function deleteWall(id) {
  clearTimeout(timers.get(id)); timers.delete(id);
  store.walls.delete(id);
  if (store.mode === 'db') await db.doc('walls/' + id).delete().catch(() => {});
  else saveLocal();
}

export async function savePhoto(p) {
  store.photos.set(p.id, p);
  if (store.mode === 'db') await db.doc('photos/' + p.id).set(clone(p)).catch(() => {});
  else saveLocal();
}

export async function deletePhoto(id) {
  store.photos.delete(id);
  if (store.mode === 'db') await db.doc('photos/' + id).delete().catch(() => {});
  else saveLocal();
}

// Undo / redo, per wall, in memory.
const undoS = new Map(), redoS = new Map();
const stack = (m, id) => (m.has(id) ? m.get(id) : m.set(id, []).get(id));
export function pushUndo(w) {
  const u = stack(undoS, w.id);
  u.push(JSON.stringify(w)); if (u.length > 100) u.shift();
  stack(redoS, w.id).length = 0;
}
function swap(from, to, w) {
  const s = stack(from, w.id);
  if (!s.length) return null;
  stack(to, w.id).push(JSON.stringify(w));
  const prev = JSON.parse(s.pop());
  saveWall(prev);
  return prev;
}
export const undo = (w) => swap(undoS, redoS, w);
export const redo = (w) => swap(redoS, undoS, w);
export const canUndo = (id) => stack(undoS, id).length > 0;
export const canRedo = (id) => stack(redoS, id).length > 0;

addEventListener('pagehide', flushAll);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
