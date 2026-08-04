/**
 * Weight units — display only.
 *
 * Everything in the database is stored in POUNDS, always. Switching units
 * never rewrites history; it converts at the display and input boundaries.
 * That keeps the coach's math, PR detection, and e1RM trends in one unit
 * forever, and means a user can flip back and forth safely.
 */

export type Units = 'lb' | 'kg';

const LB_PER_KG = 2.20462;

export function unitsOf(profileUnits?: string | null): Units {
  return profileUnits === 'kg' ? 'kg' : 'lb';
}

export function unitLabel(u: Units): string {
  return u === 'kg' ? 'kg' : 'lbs';
}

/** Stored pounds → the number shown to the user. */
export function toDisplay(lbs: number, u: Units): number {
  if (u === 'lb') return Math.round(lbs * 10) / 10;
  return Math.round((lbs / LB_PER_KG) * 2) / 2;   // kg to the nearest 0.5
}

/** A number the user typed → pounds for storage. */
export function toLbs(value: number, u: Units): number {
  if (u === 'lb') return value;
  return Math.round(value * LB_PER_KG * 10) / 10;
}

/** Smallest sensible increment for the +/- steppers. */
export function stepSize(u: Units): number {
  return u === 'kg' ? 2.5 : 5;
}

/** Formatted weight with its unit, e.g. "135 lbs" or "61.5 kg". */
export function fmtWeight(lbs: number, u: Units): string {
  const v = toDisplay(lbs, u);
  return `${v % 1 === 0 ? v : v.toFixed(1)} ${unitLabel(u)}`;
}

/** Volume/totals — rounded, thousands-separated, e.g. "6,240 lbs". */
export function fmtVolume(lbs: number, u: Units): string {
  return `${Math.round(toDisplay(lbs, u)).toLocaleString()} ${unitLabel(u)}`;
}

/** Bar weights offered by the plate calculator, in the user's units. */
export const BAR_WEIGHTS_LB = [45, 35, 33, 25, 15];
