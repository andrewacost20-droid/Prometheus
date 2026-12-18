// Where each nail goes, in words you can follow with a tape measure.
import { fmtFrac } from './units.js';
import { stairGeom } from './stairs.js';
import { wallSize, rectOf, lineY } from './model.js';

export function pieceName(p) {
  if (p.label) return p.label;
  if (p.frame) return `${p.frame.size[0]}×${p.frame.size[1]} frame`;
  return `${Math.round(p.w)}×${Math.round(p.h)} piece`;
}

export function nailPoints(p) {
  const y = p.cy + p.h / 2 - (p.hanger?.drop ?? 1);
  if ((p.hanger?.count ?? 1) === 2) {
    const s = (p.hanger.spacing || p.w / 2) / 2;
    return [{ x: p.cx - s, y }, { x: p.cx + s, y }];
  }
  return [{ x: p.cx, y }];
}

function stairText(n, g, dir, pt) {
  const s = g.stepBelow(pt.x);
  const along = fmtFrac(Math.abs(pt.x - s.nosingX));
  const up = fmtFrac(pt.y - s.surfaceY);
  const uphill = dir === 'left' ? 'left' : 'right';
  const downhill = dir === 'left' ? 'right' : 'left';
  if (s.step === 0) return `Nail ${n}: on the lower floor, ${along} to the ${downhill} of the first step's front edge, ${up} up from the floor.`;
  if (s.step === g.nosings.length) return `Nail ${n}: on the upper floor, ${along} to the ${uphill} of the top step's front edge, ${up} up from the floor.`;
  return `Nail ${n}: stand on step ${s.step}. From the front edge of step ${s.step}, go ${along} to the ${uphill} and ${up} up.`;
}

export function nailMap(wall, ref = 'left') {
  const { width, height } = wallSize(wall);
  const g = wall.kind === 'stairs' ? stairGeom(wall.stairs) : null;
  const warnings = [];
  if (g && !g.ceilingMeasured) warnings.push('The ceiling height wasn’t entered, so the top of this wall is drawn 8 ft above the steps. The nail positions below are still exact.');
  const pts = [];
  for (const p of wall.pieces) {
    const r = rectOf(p);
    const floor = Math.max(lineY(wall, r.x0), lineY(wall, r.x1), lineY(wall, p.cx));
    const top = g ? Math.min(g.topY(r.x0), g.topY(r.x1)) : height;
    if (r.x0 < -0.01 || r.x1 > width + 0.01 || r.y0 < floor - 0.01 || r.y1 > top + 0.01) warnings.push(`“${pieceName(p)}” is partly off the wall.`);
    if (p.sizeFromListing) warnings.push(`“${pieceName(p)}” uses the size from the store listing. Check the real size before you hang it.`);
    for (const pt of nailPoints(p)) pts.push({ ...pt, pieceId: p.id, label: pieceName(p) });
  }
  pts.sort((a, b) => a.x - b.x || b.y - a.y);
  const items = pts.map((pt, i) => {
    const n = i + 1;
    const text = g
      ? stairText(n, g, wall.stairs.dir, pt)
      : `Nail ${n}: ${fmtFrac(ref === 'right' ? width - pt.x : pt.x)} from the ${ref} corner, ${fmtFrac(pt.y)} up from the floor.`;
    return { n, ...pt, text };
  });
  return { items, warnings };
}
