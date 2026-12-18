// How sharp a photo will print at a given size (pixels per inch).
export function printPpi(photo, opening, zoom = 1) {
  return Math.min(photo.pxW / opening.w, photo.pxH / opening.h) / (zoom || 1);
}
export const ppiRating = (ppi) => (ppi >= 150 ? 'good' : ppi >= 100 ? 'soft' : 'poor');
