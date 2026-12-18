// Everything to buy, across walls.
import { openingSize } from './model.js';
import { pieceName } from './nails.js';

const dims = (a, b) => `${+a.toFixed(2)}×${+b.toFixed(2)}`;

export function shoppingList(walls, photosById) {
  const frames = new Map(), prints = [], art = [];
  let hooks = 0;
  for (const w of walls) {
    for (const p of w.pieces) {
      hooks += p.hanger?.count ?? 1;
      if (p.frame) {
        const size = dims(...p.frame.size);
        const mat = p.frame.mat ? dims(...p.frame.mat) : null;
        const key = `${size}|${p.frame.color}|${mat}`;
        const f = frames.get(key) || { key, size, color: p.frame.color, mat, count: 0 };
        f.count++; frames.set(key, f);
        const ph = p.image && photosById[p.image.photoId];
        if (ph && ph.kind !== 'art') {
          const o = openingSize(p.frame, false);
          prints.push({ photo: ph.name || 'Photo', size: dims(o.w, o.h), wall: w.name });
        }
      }
      if (p.kind === 'print') {
        art.push({ label: pieceName(p), size: dims(p.w, p.h), link: p.link || '', price: p.price || '', store: p.store || '', fromListing: !!p.sizeFromListing });
      }
    }
  }
  return { frames: [...frames.values()], prints, art, hooks };
}

export function shoppingText(list) {
  const out = [];
  if (list.frames.length) {
    out.push('FRAMES');
    for (const f of list.frames) out.push(`${f.count} × ${f.size} frame, ${f.color}${f.mat ? `, with mat for ${f.mat}` : ''}`);
  }
  if (list.prints.length) {
    out.push('', 'PRINTS TO ORDER');
    for (const p of list.prints) out.push(`${p.photo}: ${p.size} print (${p.wall})`);
  }
  if (list.art.length) {
    out.push('', 'ART TO BUY');
    for (const a of list.art) out.push(`${a.label}, ${a.size}${a.fromListing ? ' (size from listing, check)' : ''}${a.price ? `, ${a.price}` : ''}${a.store ? `, ${a.store}` : ''}${a.link ? `\n  ${a.link}` : ''}`);
  }
  out.push('', 'HANGING', `${list.hooks} picture hooks or nails`);
  return out.join('\n').trim();
}
