// The data model: walls, pieces (things that hang), furniture stand-ins.
import { stairGeom } from './stairs.js';

export const FRAME_SIZES = [[4, 6], [5, 7], [8, 10], [11, 14], [12, 16], [16, 20], [18, 24], [20, 24], [24, 36], [30, 40]];
export const FRAME_COLORS = { black: '#1f1d1b', white: '#f6f5f1', wood: '#a8774a', metal: '#b8b9bd' };
export const FEATURE_TYPES = { door: 'Door', window: 'Window', outlet: 'Outlet', switch: 'Light switch', thermostat: 'Thermostat', tv: 'TV', other: 'Other' };
export const FURNITURE = {
  sofa: { label: 'Sofa', w: 84, h: 34 },
  loveseat: { label: 'Loveseat', w: 64, h: 34 },
  armchair: { label: 'Armchair', w: 32, h: 34 },
  console: { label: 'Console table', w: 48, h: 30 },
  sideboard: { label: 'Sideboard', w: 60, h: 32 },
  bench: { label: 'Bench', w: 48, h: 18 },
  lamp: { label: 'Floor lamp', w: 14, h: 62 },
  tallplant: { label: 'Tall plant', w: 24, h: 60 },
  smallplant: { label: 'Small plant', w: 12, h: 24 },
  headboard: { label: 'Bed headboard', w: 60, h: 50 },
};

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function newWall({ kind = 'flat', name = 'New wall', room = '' } = {}) {
  return {
    id: uid(), name, room, kind,
    width: 144, height: 96,
    stairs: kind === 'stairs'
      ? { dir: 'right', lowerLen: 36, upperLen: 36, steps: 14, rise: 7.5, run: 10, landings: [], ceilBottom: null, ceilTop: null }
      : null,
    features: [], pieces: [], furniture: [], photo: null,
    eyeLevel: 57, updatedAt: 0,
  };
}

export function outerSize(frame, landscape) {
  const [a, b] = frame.size, t = 2 * (frame.border ?? 1);
  return landscape ? { w: b + t, h: a + t } : { w: a + t, h: b + t };
}

export function openingSize(frame, landscape) {
  const [a, b] = frame.mat || frame.size;
  return landscape ? { w: b, h: a } : { w: a, h: b };
}

export function defaultHanger(w) {
  return w >= 24 ? { count: 2, drop: 1, spacing: Math.round(w * 4) / 8 } : { count: 1, drop: 1, spacing: 0 };
}

export function newPiece(p = {}) {
  const piece = {
    id: uid(), kind: 'frame', shape: 'rect', cx: 0, cy: 57, w: 10, h: 12, landscape: false,
    frame: null, image: null, label: '', link: '', store: '', price: '', sizeFromListing: false,
    hanger: null, z: 0, ...p,
  };
  if (piece.frame) Object.assign(piece, outerSize(piece.frame, piece.landscape));
  if (!piece.hanger) piece.hanger = defaultHanger(piece.w);
  return piece;
}

export function newFurniture(type, x = 0) {
  const f = FURNITURE[type] || FURNITURE.sofa;
  return { id: uid(), type, label: f.label, x, w: f.w, h: f.h, inPhoto: false };
}

export function wallSize(wall) {
  if (wall.kind === 'stairs') {
    const g = stairGeom(wall.stairs);
    return { width: g.width, height: g.height };
  }
  return { width: wall.width, height: wall.height };
}

export function lineY(wall, x) {
  return wall.kind === 'stairs' ? stairGeom(wall.stairs).lineY(x) : 0;
}

export function rectOf(it) {
  return { x0: it.cx - it.w / 2, y0: it.cy - it.h / 2, x1: it.cx + it.w / 2, y1: it.cy + it.h / 2 };
}
