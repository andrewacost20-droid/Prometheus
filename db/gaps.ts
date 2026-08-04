/**
 * Equipment gap detection.
 *
 * Some equipment selections make a major muscle group genuinely untrainable.
 * The clearest case: with no pull-up bar, no bands, and no rack, there is not a
 * single back exercise in the library that works — all 61 need something to
 * pull against. That is a real physical constraint, not a library shortcoming.
 *
 * The failure mode worth avoiding is silence. Before this existed, such a user
 * got a program with no back work and no explanation, and the trainer rubric
 * audit (tools/sim/trainer_rubric.ts) is what surfaced it. A coach in that
 * situation would say "you can't train your back with nothing — get a band" and
 * so does the app now.
 */

import { EQUIPMENT_CATALOG, fitsOwnedItems } from './equipmentCatalog';

/** Movement ids that are the only route to each major muscle group. */
const MUSCLE_ROUTES: Record<string, { label: string; movements: string[]; fix: string }> = {
  back: {
    label: 'Back',
    movements: ['mv_horiz_pull', 'mv_vert_pull'],
    fix: 'A doorway resistance band or a pull-up bar unlocks it — bands are the cheapest option.',
  },
  chest: {
    label: 'Chest',
    movements: ['mv_horiz_push', 'mv_incline_push'],
    fix: 'Push-ups cover this with no equipment at all.',
  },
  quads: {
    label: 'Quads',
    movements: ['mv_squat', 'mv_lunge', 'mv_leg_ext'],
    fix: 'Bodyweight squats and lunges cover this.',
  },
  hamstrings: {
    label: 'Hamstrings',
    movements: ['mv_hip_hinge', 'mv_leg_curl'],
    fix: 'Single-leg hinges and glute bridges help; a band adds more.',
  },
  shoulders: {
    label: 'Shoulders',
    movements: ['mv_vert_push', 'mv_lateral_raise', 'mv_rear_delt'],
    fix: 'Pike push-ups cover pressing; bands or dumbbells add raises.',
  },
};

export interface EquipmentGap {
  muscle: string;
  label:  string;
  fix:    string;
}

/**
 * Which major muscles cannot be trained at all with this equipment set.
 *
 * `candidates` is the list of (name, equipment, movementId) rows from the
 * exercise library — passed in rather than queried so this stays pure and
 * testable.
 */
export function findEquipmentGaps(
  owned: Set<string>,
  candidates: Array<{ name: string; equipment: string | null; movementId: string | null }>,
): EquipmentGap[] {
  const gaps: EquipmentGap[] = [];

  for (const [muscle, route] of Object.entries(MUSCLE_ROUTES)) {
    const usable = candidates.some(c =>
      route.movements.includes(c.movementId ?? '') &&
      fitsOwnedItems(c.name, c.equipment, owned),
    );
    if (!usable) gaps.push({ muscle, label: route.label, fix: route.fix });
  }

  return gaps;
}

/** One short sentence for the intake screen. Null when nothing is missing. */
export function gapWarning(gaps: EquipmentGap[]): string | null {
  if (gaps.length === 0) return null;

  const names = gaps.map(g => g.label.toLowerCase());
  const list =
    names.length === 1 ? names[0]
    : names.length === 2 ? `${names[0]} and ${names[1]}`
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

  return `With this equipment I can't program ${list}. ${gaps[0].fix}`;
}

/** True when the user owns nothing that the catalog recognises. */
export function ownsNothing(owned: Set<string>): boolean {
  const real = EQUIPMENT_CATALOG.filter(i => i.category !== 'cardio').map(i => i.id);
  return !real.some(id => owned.has(id));
}
