// Your photos, and pasting pictures from stores.
import { S, hooks } from './ctx.js';
import { h, openSheet, closeSheet, toast } from './ui.js';
import { store, savePhoto, deletePhoto } from './store.js';
import { readImage, storeImage, photoUrl } from './images.js';
import { uid } from './model.js';
import { curWall, edit, addPiece, selPieces } from './act.js';

// Read, shrink and store one picture. kind: 'photo' (yours) | 'art' (a store's picture) | 'room'.
export async function addImage(file, kind = 'photo', name = '') {
  const { blob, pxW, pxH } = await readImage(file);
  const id = uid();
  const { assetId } = await storeImage(id, blob);
  const p = { id, assetId, name: (name || file.name || (kind === 'art' ? 'Pasted picture' : 'Photo')).replace(/\.[a-z0-9]+$/i, '').slice(0, 60), pxW, pxH, kind, addedAt: Date.now() };
  await savePhoto(p);
  return p;
}

// Put a picture into the selected frame or print, or onto the wall as something new.
export function placePhoto(photo, { targetId, asPrint } = {}) {
  const w = curWall();
  if (!w) return;
  const target = targetId ? w.pieces.find((p) => p.id === targetId) : (S.sel.size === 1 ? selPieces(w)[0] : null);
  const image = { photoId: photo.id, zoom: 1, ox: 0, oy: 0 };
  if (target) {
    edit((ww) => { const q = ww.pieces.find((p) => p.id === target.id); if (q) { q.image = image; if (q.kind === 'print' && !q.label && photo.name) q.label = photo.name; } });
    return;
  }
  const land = photo.pxW > photo.pxH;
  if (asPrint) {
    const long = 24, short = Math.round((long * Math.min(photo.pxW, photo.pxH)) / Math.max(photo.pxW, photo.pxH) * 8) / 8;
    addPiece({ kind: 'print', w: land ? long : short, h: land ? short : long, image, label: photo.name || '' });
  } else {
    addPiece({ kind: 'frame', frame: { size: [8, 10], color: 'black', border: 1, mat: [5, 7] }, landscape: land, image });
  }
}

async function addFiles(files, kind, after) {
  const list = [...files];
  if (!list.length) return;
  toast(list.length > 1 ? `Adding ${list.length} pictures…` : 'Adding the picture…');
  const added = [];
  for (const f of list) {
    try { added.push(await addImage(f, kind)); } catch (e) { toast(e.message || 'That picture couldn’t be added.'); }
  }
  if (added.length) toast(added.length > 1 ? `${added.length} pictures added` : 'Picture added');
  after?.(added);
}

function fileButton(label, onFiles, { multiple = true, cls = 'b' } = {}) {
  const inp = h('input', { type: 'file', accept: 'image/*', multiple, hidden: true, onchange: () => { onFiles(inp.files); inp.value = ''; } });
  return [h('button', { type: 'button', class: cls, onclick: () => inp.click() }, label), inp];
}

// Library: pick a photo for a frame, or add a new framed photo.
export function openLibrary(targetId) {
  openSheet(targetId ? 'Choose a photo' : 'Your photos', (b, close) => {
    let removing = false;
    const grid = h('div', { class: 'tiles' });
    const draw = () => {
      grid.innerHTML = '';
      const list = [...store.photos.values()].filter((p) => p.kind === 'photo' || p.kind === 'art').sort((a, c) => (c.addedAt || 0) - (a.addedAt || 0));
      if (!list.length) grid.append(h('p', { class: 'hint' }, 'No photos yet. Add some from your phone or computer.'));
      for (const p of list) {
        const url = photoUrl(p);
        grid.append(h('button', { type: 'button', class: 'tile', 'aria-label': removing ? `Remove ${p.name}` : `Use ${p.name}`, onclick: () => {
          if (removing) { deletePhoto(p.id).then(draw); return; }
          close(); placePhoto(p, { targetId, asPrint: p.kind === 'art' });
        } }, url ? h('img', { src: url, alt: '' }) : h('span', { class: 'hint' }, p.name)));
      }
    };
    const w = curWall();
    const sel = w && S.sel.size === 1 ? selPieces(w)[0] : null;
    b.append(
      h('p', { class: 'hint' }, targetId || sel ? 'Tap a photo to put it in the selected frame.' : 'Tap a photo to put it on the wall in an 8×10 frame. Select a frame first to fill that one.'),
      h('div', { class: 'row' }, ...fileButton('Add photos', (files) => addFiles(files, 'photo', draw)),
        h('button', { type: 'button', class: 'b ghost', onclick: (e) => { removing = !removing; e.currentTarget.textContent = removing ? 'Done removing' : 'Remove photos'; draw(); } }, 'Remove photos')),
      grid);
    draw();
  });
}

// ---- paste ----
async function blobFromImgEl(img) {
  await (img.complete ? Promise.resolve() : new Promise((r, j) => { img.onload = r; img.onerror = j; }));
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  c.getContext('2d').drawImage(img, 0, 0);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}

let pasteTarget = null;
async function usePasted(file) {
  closeSheet();
  try {
    const photo = await addImage(file, 'art', 'Pasted picture');
    placePhoto(photo, { targetId: pasteTarget, asPrint: true });
    toast('Picture pasted');
  } catch (e) { toast(e.message || 'That picture couldn’t be pasted.'); }
  pasteTarget = null;
}

const NO_PICTURE = 'There was no picture to paste. In the store, press and hold the picture and tap Copy (not Copy link), then paste again.';

function imageFromClipboard(e) {
  const items = [...(e.clipboardData?.items || [])];
  const it = items.find((x) => x.kind === 'file' && /^image\//.test(x.type));
  return it ? it.getAsFile() : null;
}

document.addEventListener('paste', (e) => {
  if (!S.wallId) return;
  const t = e.target;
  const inPasteBox = t?.closest?.('.paste-target');
  if (!inPasteBox && t?.closest?.('input,textarea,[contenteditable]')) return;
  const f = imageFromClipboard(e);
  if (f) { e.preventDefault(); usePasted(f); return; }
  if (inPasteBox) {
    // Some browsers drop the picture into the box instead of handing it over: read it back from there.
    setTimeout(async () => {
      const img = inPasteBox.querySelector('img');
      inPasteBox.innerHTML = '';
      inPasteBox.textContent = 'Press and hold here, then tap Paste';
      if (!img) { toast(NO_PICTURE); return; }
      try { usePasted(await blobFromImgEl(img)); } catch { toast('That picture is protected by the store, so it can’t be pasted. Save it to your photos and use Choose from Photos.'); }
    }, 60);
  } else if (!e.clipboardData?.getData('text')) toast(NO_PICTURE);
});

export function openPaste(targetId) {
  const w = curWall();
  pasteTarget = targetId || (w && S.sel.size === 1 ? selPieces(w)[0]?.id : null) || null;
  const target = pasteTarget && w?.pieces.find((p) => p.id === pasteTarget);
  openSheet('Paste a picture', (b) => {
    const box = h('div', { class: 'paste-target', contenteditable: 'true', role: 'textbox', 'aria-label': 'Paste the picture here', inputmode: 'none' }, 'Press and hold here, then tap Paste');
    box.addEventListener('beforeinput', (e) => { if (e.inputType !== 'insertFromPaste') e.preventDefault(); });
    const [pick, inp] = fileButton('Choose from Photos', (files) => { if (files[0]) usePasted(files[0]); }, { multiple: false, cls: 'b ghost' });
    b.append(
      h('ol', { class: 'how' },
        h('li', {}, 'In the store’s page or app, press and hold the picture of the print, then tap Copy.'),
        h('li', {}, 'Come back here, press and hold the box below, then tap Paste. On a computer, click the box and press Ctrl+V or ⌘V.')),
      h('p', { class: 'hint' }, target ? `It goes into “${target.label || 'the selected piece'}”.` : 'It goes on the wall as a new print, about 24" on the long side. Change the size after.'),
      box,
      h('p', { class: 'hint' }, 'If pasting doesn’t work, save the picture to your photos first, then:'),
      h('div', { class: 'row' }, pick, inp));
  });
}

hooks.openLibrary = openLibrary;
hooks.openPaste = openPaste;
