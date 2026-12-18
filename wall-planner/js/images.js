// Reading, shrinking and storing pictures.
const MAX_SIDE = 2400;
let assetsP = null;
const blobUrls = new Map();

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('wallplanner', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('blobs');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbPut(id, blob) {
  const db = await idb();
  await new Promise((res, rej) => { const t = db.transaction('blobs', 'readwrite'); t.objectStore('blobs').put(blob, id); t.oncomplete = res; t.onerror = () => rej(t.error); });
}
async function idbGet(id) {
  const db = await idb();
  return new Promise((res) => { const t = db.transaction('blobs'); const q = t.objectStore('blobs').get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
}

function loadImg(url) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('decode')); i.src = url; });
}

export async function decode(blob) {
  try { return await createImageBitmap(blob); } catch {
    const url = URL.createObjectURL(blob);
    try { return await loadImg(url); } finally { URL.revokeObjectURL(url); }
  }
}

// -> {blob, pxW, pxH}: original pixel size kept for the print-sharpness check.
export async function readImage(file) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('That isn’t a picture.');
  let img;
  try { img = await decode(file); } catch { throw new Error('This picture couldn’t be opened. Try saving it as a JPEG or PNG first.'); }
  const pxW = img.width, pxH = img.height;
  const s = Math.min(1, MAX_SIDE / Math.max(pxW, pxH));
  const c = document.createElement('canvas');
  c.width = Math.round(pxW * s); c.height = Math.round(pxH * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  img.close?.();
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise((r) => c.toBlob(r, type, 0.86));
  return { blob, pxW, pxH };
}

// Straighten a quad of an image into a w×h rectangle (inverse perspective sampling).
export async function warpToRect(srcBlob, quad, outW, outH, Hinv) {
  const img = await decode(srcBlob);
  const sc = document.createElement('canvas');
  sc.width = img.width; sc.height = img.height;
  const sx = sc.getContext('2d'); sx.drawImage(img, 0, 0);
  const src = sx.getImageData(0, 0, sc.width, sc.height).data;
  const oc = document.createElement('canvas'); oc.width = outW; oc.height = outH;
  const ox = oc.getContext('2d'); const out = ox.createImageData(outW, outH);
  for (let v = 0; v < outH; v++) for (let u = 0; u < outW; u++) {
    const w = Hinv[6] * u + Hinv[7] * v + Hinv[8];
    const x = Math.round((Hinv[0] * u + Hinv[1] * v + Hinv[2]) / w), y = Math.round((Hinv[3] * u + Hinv[4] * v + Hinv[5]) / w);
    const o = (v * outW + u) * 4;
    if (x >= 0 && y >= 0 && x < sc.width && y < sc.height) {
      const i = (y * sc.width + x) * 4;
      out.data[o] = src[i]; out.data[o + 1] = src[i + 1]; out.data[o + 2] = src[i + 2]; out.data[o + 3] = 255;
    } else { out.data[o] = 233; out.data[o + 1] = 229; out.data[o + 2] = 222; out.data[o + 3] = 255; }
  }
  ox.putImageData(out, 0, 0);
  return new Promise((r) => oc.toBlob(r, 'image/jpeg', 0.88));
}

async function assets() {
  if (!assetsP) assetsP = (window.claude?.use ? window.claude.use('assets').catch(() => null) : Promise.resolve(null));
  return assetsP;
}

// -> {assetId, url}. Uses the page's asset store; falls back to this device.
export async function storeImage(id, blob) {
  const a = await assets();
  if (a) {
    const r = await a.upload(blob);
    return { assetId: r.id, url: r.url || '/_blob/' + r.id };
  }
  await idbPut(id, blob).catch(() => {});
  const url = URL.createObjectURL(blob);
  blobUrls.set(id, url);
  return { assetId: null, url };
}

export async function restoreLocal(id) {
  if (blobUrls.has(id)) return blobUrls.get(id);
  const b = await idbGet(id).catch(() => null);
  if (!b) return null;
  const url = URL.createObjectURL(b);
  blobUrls.set(id, url);
  return url;
}

export function photoUrl(p) {
  if (!p) return '';
  if (p.assetId) return '/_blob/' + p.assetId;
  return blobUrls.get(p.id) || '';
}

export async function photoBlob(p) {
  if (p.assetId) { const r = await fetch('/_blob/' + p.assetId); return r.blob(); }
  return idbGet(p.id);
}
