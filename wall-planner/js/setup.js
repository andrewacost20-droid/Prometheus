// Adding a wall and entering its measurements (flat walls and stair walls).
import { hooks } from './ctx.js';
import { h, openSheet, field } from './ui.js';
import { store, saveWall, pushUndo } from './store.js';
import { newWall, FEATURE_TYPES, uid } from './model.js';
import { parseInches, fmtIn } from './units.js';

const FEATURE_DEFAULTS = { door: [36, 80, 0], window: [36, 48, 36], outlet: [3, 5, 12], switch: [3, 5, 48], thermostat: [4, 4, 52], tv: [56, 32, 40], other: [12, 12, 36] };

function lenInput(value, opts = {}) {
  return h('input', { inputmode: 'decimal', value: value == null ? '' : fmtIn(value), placeholder: opts.placeholder || '', 'aria-label': opts.aria || '' });
}
function readLen(inp, { min = 0.5, max = 1200, optional = false, name }) {
  const t = inp.value.trim();
  if (!t && optional) return { ok: true, v: null };
  const v = parseInches(t);
  if (v == null || v < min || v > max) return { ok: false, msg: `${name}: enter a length like ${max > 200 ? `96 or 8' 2"` : '7.5'}` };
  return { ok: true, v };
}

// The stair "how to measure" drawing: a side view of the steps with lettered measurements.
const STAIR_FIG = `<svg viewBox="0 0 320 170" role="img" aria-label="How to measure a stair wall: A is the wall before the first step, B is the height of one step, C is the depth of one step, D is the wall after the top step, E and F are the ceiling heights.">
<g fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 150H70V135H90V120H110V105H130V90H150V75H170V60H190V45H250"/><path d="M10 150V10M250 45V10" stroke-dasharray="3 3" opacity=".5"/><path d="M10 14L250 14" opacity=".35"/></g>
<g stroke="var(--tape)" stroke-width="2" fill="none"><path d="M10 160H70M10 156v8M70 156v8"/><path d="M96 135V120M92 135h8M92 120h8"/><path d="M90 113H110M90 109v8M110 109v8"/><path d="M190 37H250M190 33v8M250 33v8"/><path d="M76 135V18M72 18h8"/><path d="M196 45V18M192 18h8"/></g>
<g font-size="12" font-weight="700" fill="currentColor"><text x="36" y="168">A</text><text x="100" y="131">B</text><text x="96" y="106">C</text><text x="216" y="32">D</text><text x="80" y="80">E</text><text x="200" y="34">F</text></g></svg>`;

export function openSetup(existing, { kind = 'flat', onDone } = {}) {
  const isNew = !existing;
  const w = existing ? structuredClone(existing) : newWall({ kind, name: kind === 'stairs' ? 'Staircase' : 'Living room wall', room: kind === 'stairs' ? 'Stairs' : 'Living room' });
  openSheet(isNew ? (kind === 'stairs' ? 'New staircase wall' : 'New wall') : 'Wall measurements', (b, close) => {
    const err = h('p', { class: 'err', role: 'alert' });
    const name = h('input', { value: w.name, maxlength: 60 });
    const rooms = [...new Set([...store.walls.values()].map((x) => x.room).filter(Boolean))];
    const dl = h('datalist', { id: 'rooms' }, ...rooms.map((r) => h('option', { value: r })));
    const room = h('input', { value: w.room || '', maxlength: 40, list: 'rooms', placeholder: 'e.g. Living room' });
    const eye = lenInput(w.eyeLevel ?? 57);
    b.append(err, field('Name', name), field('Room', room), dl);
    let read;
    if (w.kind !== 'stairs') {
      const wi = lenInput(w.width, { placeholder: `e.g. 12' 4"` }), hi = lenInput(w.height, { placeholder: `e.g. 8'` });
      b.append(
        h('p', { class: 'hint' }, 'Measure corner to corner along the floor, and floor to ceiling. Feet and inches work: 12\' 4".'),
        h('div', { class: 'row' }, field('Width', wi), field('Height', hi)),
      );
      const feats = h('div', { class: 'feats' });
      const rows = [];
      const addRow = (f) => {
        const type = h('select', { 'aria-label': 'Type' }, ...Object.entries(FEATURE_TYPES).map(([k, v]) => h('option', { value: k, selected: k === f.type || null }, v)));
        const fx = lenInput(f.x, { aria: 'From the left corner' }), fy = lenInput(f.y, { aria: 'Up from the floor' }), fw = lenInput(f.w, { aria: 'Width' }), fh = lenInput(f.h, { aria: 'Height' });
        const r = { id: f.id, type, fx, fy, fw, fh };
        const el = h('div', { class: 'feat' }, type,
          field('From left', fx), field('Up', fy), field('W', fw), field('H', fh),
          h('button', { type: 'button', class: 'b ghost sm', 'aria-label': 'Remove', onclick: () => { rows.splice(rows.indexOf(r), 1); el.remove(); } }, 'Remove'));
        type.addEventListener('change', () => { const d = FEATURE_DEFAULTS[type.value]; fw.value = d[0]; fh.value = d[1]; fy.value = d[2]; });
        rows.push(r); feats.append(el);
      };
      w.features.forEach(addRow);
      b.append(
        h('h3', {}, 'Doors, windows, outlets, TV'),
        h('p', { class: 'hint' }, 'Optional. Measure from the left corner to the left side of each one, and from the floor to its bottom.'),
        feats,
        h('button', { type: 'button', class: 'b ghost', onclick: () => { const d = FEATURE_DEFAULTS.window; addRow({ id: uid(), type: 'window', x: 24, y: d[2], w: d[0], h: d[1] }); } }, 'Add a door, window or outlet'),
      );
      read = () => {
        const W = readLen(wi, { min: 12, max: 1200, name: 'Width' }), H = readLen(hi, { min: 24, max: 600, name: 'Height' });
        if (!W.ok) return W.msg; if (!H.ok) return H.msg;
        const features = [];
        for (const r of rows) {
          const vals = [readLen(r.fx, { min: 0, max: 1200, name: 'From left' }), readLen(r.fy, { min: 0, max: 600, name: 'Up' }), readLen(r.fw, { min: 0.5, max: 600, name: 'Width' }), readLen(r.fh, { min: 0.5, max: 600, name: 'Height' })];
          const bad = vals.find((v) => !v.ok);
          if (bad) return `${FEATURE_TYPES[r.type.value]}: ${bad.msg}`;
          features.push({ id: r.id || uid(), type: r.type.value, x: vals[0].v, y: vals[1].v, w: vals[2].v, h: vals[3].v });
        }
        w.width = W.v; w.height = H.v; w.features = features;
        return null;
      };
    } else {
      const st = w.stairs;
      const dir = h('div', { class: 'seg' },
        ...[['right', 'Goes up to the right'], ['left', 'Goes up to the left']].map(([k, t]) => h('button', { type: 'button', class: st.dir === k ? 'on' : '', onclick: (e) => { st.dir = k; dir.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === e.currentTarget)); } }, t)));
      const steps = h('input', { inputmode: 'numeric', value: String(st.steps), 'aria-label': 'Number of steps' });
      const rise = lenInput(st.rise), run = lenInput(st.run), lo = lenInput(st.lowerLen), up = lenInput(st.upperLen);
      const cb = lenInput(st.ceilBottom, { placeholder: 'optional' }), ct = lenInput(st.ceilTop, { placeholder: 'optional' });
      const lands = h('div', { class: 'feats' });
      const lrows = [];
      const addLanding = (l) => {
        const after = h('input', { inputmode: 'numeric', value: String(l.afterStep), 'aria-label': 'After step' }), len = lenInput(l.length);
        const r = { after, len };
        const el = h('div', { class: 'feat' }, field('After step', after), field('Landing length', len), h('button', { type: 'button', class: 'b ghost sm', onclick: () => { lrows.splice(lrows.indexOf(r), 1); el.remove(); } }, 'Remove'));
        lrows.push(r); lands.append(el);
      };
      (st.landings || []).forEach(addLanding);
      b.append(
        h('figure', { class: 'fig', html: STAIR_FIG }),
        h('ol', { class: 'how' },
          h('li', {}, 'Count the steps from the bottom floor to the top floor (count each step you climb, including the last one onto the top floor).'),
          h('li', {}, h('b', {}, 'B'), ' and ', h('b', {}, 'C'), ': measure one step. Height of one step, and depth from one front edge to the next.'),
          h('li', {}, h('b', {}, 'A'), ': the wall at the bottom, from its end to the front edge of the first step. ', h('b', {}, 'D'), ': the wall at the top, from the top step’s front edge to its end.'),
          h('li', {}, h('b', {}, 'E'), ' and ', h('b', {}, 'F'), ' (optional): ceiling height straight above the first step’s front edge, and above the top step’s front edge. Skip them if the ceiling is out of reach: art only goes 3 to 7 ft above the steps.')),
        field('Direction', dir),
        h('div', { class: 'row' }, field('Steps', steps), field('B  step height', rise), field('C  step depth', run)),
        h('div', { class: 'row' }, field('A  wall at bottom', lo), field('D  wall at top', up)),
        h('div', { class: 'row' }, field('E  ceiling at bottom', cb), field('F  ceiling at top', ct)),
        h('h3', {}, 'Landings'),
        h('p', { class: 'hint' }, 'Only if the stairs have a flat landing partway up along this wall.'),
        lands,
        h('button', { type: 'button', class: 'b ghost', onclick: () => addLanding({ afterStep: Math.round(st.steps / 2), length: 36 }) }, 'Add a landing'),
      );
      read = () => {
        const n = Number(steps.value);
        if (!Number.isInteger(n) || n < 2 || n > 40) return 'Steps: enter a whole number from 2 to 40';
        const vals = { rise: readLen(rise, { min: 3, max: 14, name: 'Step height' }), run: readLen(run, { min: 6, max: 24, name: 'Step depth' }), lowerLen: readLen(lo, { min: 0, max: 600, name: 'Wall at bottom' }), upperLen: readLen(up, { min: 0, max: 600, name: 'Wall at top' }), ceilBottom: readLen(cb, { min: 24, max: 600, optional: true, name: 'Ceiling at bottom' }), ceilTop: readLen(ct, { min: 24, max: 600, optional: true, name: 'Ceiling at top' }) };
        if (lo.value.trim() === '0') vals.lowerLen = { ok: true, v: 0 };
        if (up.value.trim() === '0') vals.upperLen = { ok: true, v: 0 };
        for (const v of Object.values(vals)) if (!v.ok) return v.msg;
        if ((vals.ceilBottom.v == null) !== (vals.ceilTop.v == null)) return 'Ceiling: enter both heights, or leave both empty';
        const landings = [];
        for (const r of lrows) {
          const a = Number(r.after.value), l = readLen(r.len, { min: 6, max: 240, name: 'Landing length' });
          if (!Number.isInteger(a) || a < 1 || a >= n) return `Landing: "after step" must be between 1 and ${n - 1}`;
          if (!l.ok) return l.msg;
          landings.push({ afterStep: a, length: l.v });
        }
        Object.assign(st, { steps: n, landings, ...Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, v.v])) });
        return null;
      };
    }
    b.append(field('Eye level', eye, 'The center of each piece or group usually sits 57" to 60" up (above the steps on a staircase).'));
    b.append(h('div', { class: 'row end sticky' },
      h('button', { type: 'button', class: 'b ghost', onclick: close }, 'Cancel'),
      h('button', { type: 'button', class: 'b', onclick: () => {
        const e = read();
        const ev = readLen(eye, { min: 36, max: 84, name: 'Eye level' });
        const msg = e || (!ev.ok && ev.msg) || (!name.value.trim() && 'Give the wall a name');
        if (msg) { err.textContent = msg; err.scrollIntoView({ block: 'nearest' }); return; }
        w.name = name.value.trim().slice(0, 60); w.room = room.value.trim().slice(0, 40); w.eyeLevel = ev.v;
        if (!isNew) pushUndo(existing);
        saveWall(w);
        close();
        onDone?.(w);
        hooks.render();
      } }, isNew ? 'Create wall' : 'Save')));
  });
}
