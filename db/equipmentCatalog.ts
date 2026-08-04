/**
 * Equipment catalog — granular inventory the user checks off during intake.
 *
 * The old 3-bucket question (commercial_gym / home_gym_basic / bodyweight)
 * still exists but now acts as a PRESET that pre-checks items in the grid.
 * The user can then customize. profile.equipmentItems stores the final list
 * as comma-separated ids; '' means "never customized" → derive from preset.
 *
 * Exercise matching: requiredItems(name, storedEquip) returns groups of
 * alternatives — the exercise fits if EVERY group has at least one owned item.
 */

export type EquipCategory = 'free_weights' | 'machines' | 'other' | 'cardio';

export interface EquipmentItem {
  id:       string;
  label:    string;
  category: EquipCategory;
}

export const EQUIPMENT_CATALOG: EquipmentItem[] = [
  // ── Free weights ──────────────────────────────────────────────────────────
  { id: 'barbell',                label: 'Barbell',                 category: 'free_weights' },
  { id: 'dumbbells',              label: 'Dumbbells',               category: 'free_weights' },
  { id: 'kettlebells',            label: 'Kettlebells',             category: 'free_weights' },
  { id: 'ez_bar',                 label: 'EZ Curl Bar',             category: 'free_weights' },
  { id: 'trap_bar',               label: 'Trap Bar',                category: 'free_weights' },
  // ── Machines ──────────────────────────────────────────────────────────────
  { id: 'cable_machine',          label: 'Cable Machine',           category: 'machines' },
  { id: 'lat_pulldown',           label: 'Lat Pulldown',            category: 'machines' },
  { id: 'seated_row_machine',     label: 'Seated Row Machine',      category: 'machines' },
  { id: 'chest_press_machine',    label: 'Chest Press Machine',     category: 'machines' },
  { id: 'pec_deck',               label: 'Pec Deck',                category: 'machines' },
  { id: 'shoulder_press_machine', label: 'Shoulder Press Machine',  category: 'machines' },
  { id: 'leg_press',              label: 'Leg Press',               category: 'machines' },
  { id: 'hack_squat',             label: 'Hack Squat Machine',      category: 'machines' },
  { id: 'smith_machine',          label: 'Smith Machine',           category: 'machines' },
  { id: 'leg_extension_machine',  label: 'Leg Extension Machine',   category: 'machines' },
  { id: 'leg_curl_machine',       label: 'Leg Curl Machine',        category: 'machines' },
  { id: 'calf_machine',           label: 'Calf Raise Machine',      category: 'machines' },
  { id: 'hip_abduction_machine',  label: 'Hip Ab/Adduction Machine',category: 'machines' },
  { id: 'preacher_curl_machine',  label: 'Preacher Curl Bench',     category: 'machines' },
  // ── Other ─────────────────────────────────────────────────────────────────
  { id: 'flat_bench',             label: 'Flat Bench',              category: 'other' },
  { id: 'adjustable_bench',       label: 'Adjustable Bench',        category: 'other' },
  { id: 'squat_rack',             label: 'Squat Rack',              category: 'other' },
  { id: 'pull_up_bar',            label: 'Pull-Up Bar',             category: 'other' },
  { id: 'dip_bar',                label: 'Dip Bar / Station',       category: 'other' },
  { id: 'resistance_bands',       label: 'Resistance Bands',        category: 'other' },
  { id: 'ab_wheel',               label: 'Ab Wheel',                category: 'other' },
  { id: 'ghd',                    label: 'GHD / Back Extension',    category: 'other' },
  // ── Cardio ────────────────────────────────────────────────────────────────
  // Kept in their own category so they never count toward the "full gym"
  // machine heuristic below, and never gate a lifting exercise.
  { id: 'outdoor',                label: 'Outdoor space',           category: 'cardio' },
  { id: 'treadmill',              label: 'Treadmill',               category: 'cardio' },
  { id: 'stationary_bike',        label: 'Stationary Bike',         category: 'cardio' },
  { id: 'rower',                  label: 'Rowing Machine',          category: 'cardio' },
  { id: 'elliptical',             label: 'Elliptical',              category: 'cardio' },
  { id: 'stair_climber',          label: 'Stair Climber',           category: 'cardio' },
  { id: 'jump_rope',              label: 'Jump Rope',               category: 'cardio' },
];

const ALL_ITEM_IDS = EQUIPMENT_CATALOG.map(i => i.id);

// 'outdoor' is in every preset: walking and running need nothing but a door,
// which is what keeps cardio available to bodyweight and home users.
export const PRESET_ITEMS: Record<string, string[]> = {
  commercial_gym: ALL_ITEM_IDS,
  home_gym_basic: ['barbell', 'dumbbells', 'flat_bench', 'adjustable_bench', 'squat_rack', 'pull_up_bar', 'outdoor'],
  bodyweight:     ['pull_up_bar', 'outdoor'],
};

/** Resolve the owned-item set for a profile (customized list or preset fallback). */
export function itemsForProfile(equipment: string, equipmentItems?: string | null): Set<string> {
  if (equipmentItems && equipmentItems.trim().length > 0) {
    return new Set(equipmentItems.split(',').map(s => s.trim()).filter(Boolean));
  }
  return new Set(PRESET_ITEMS[equipment] ?? ALL_ITEM_IDS);
}

// ---------------------------------------------------------------------------
// Exercise → required items
// ---------------------------------------------------------------------------

const MACHINE_COUNT = EQUIPMENT_CATALOG.filter(i => i.category === 'machines').length;

/**
 * Groups of alternatives; every group must be satisfied by owning ≥1 item.
 * Empty array = no equipment needed (true bodyweight).
 */
export function requiredItems(name: string, storedEquip?: string | null): string[][] {
  const n = name.toLowerCase();
  const groups: string[][] = [];

  // Bench requirement — ONLY for free-weight movements. Incline push-ups and
  // machine incline presses don't need a bench.
  function addBenchRequirement() {
    const usesBench = n.includes('bench') || n.includes('fly') || n.includes('flye');
    if (n.includes('incline') || n.includes('decline')) {
      groups.push(['adjustable_bench']);
    } else if (usesBench) {
      groups.push(['flat_bench', 'adjustable_bench']);
    }
  }

  // EZ / trap bar before the generic barbell check
  if (n.includes('ez-bar') || n.includes('ez bar') || n.includes('ez curl')) {
    groups.push(['ez_bar', 'barbell']);
    return groups;
  }
  if (n.includes('trap bar') || n.includes('hex bar')) {
    groups.push(['trap_bar']);
    return groups;
  }

  // Band-loaded variants ("Deadlift with Bands", "Reverse Band Bench") need
  // bands regardless of the base implement
  if (n.includes('band')) groups.push(['resistance_bands']);

  switch (storedEquip) {
    case 'barbell':
      groups.push(['barbell']);
      addBenchRequirement();
      // Back/front squats need somewhere to unrack the bar
      if (n.includes('squat') && !n.includes('goblet')) groups.push(['squat_rack', 'smith_machine']);
      return groups;

    case 'dumbbell':
      groups.push(n.includes('kettlebell') ? ['kettlebells'] : ['dumbbells']);
      addBenchRequirement();
      return groups;

    case 'cable':
      if (n.includes('pulldown') || n.includes('pull-down') || n.includes('lat pull')) {
        groups.push(['lat_pulldown', 'cable_machine']);
      } else if (n.includes('seated row') || n.includes('cable row')) {
        groups.push(['seated_row_machine', 'cable_machine']);
      } else {
        groups.push(['cable_machine']);
      }
      return groups;

    case 'machine': {
      if (n.includes('smith'))                                   groups.push(['smith_machine']);
      else if (n.includes('leg press'))                          groups.push(['leg_press']);
      else if (n.includes('hack squat'))                         groups.push(['hack_squat']);
      else if (n.includes('leg curl') || n.includes('hamstring curl')) groups.push(['leg_curl_machine']);
      else if (n.includes('leg extension'))                      groups.push(['leg_extension_machine']);
      else if (n.includes('pec deck') || n.includes('chest fly machine') || n.includes('butterfly') || n.includes('machine flye')) groups.push(['pec_deck']);
      else if (n.includes('chest press') || n.includes('machine bench press')) groups.push(['chest_press_machine']);
      else if (n.includes('shoulder') && n.includes('press'))    groups.push(['shoulder_press_machine']);
      else if (n.includes('row'))                                groups.push(['seated_row_machine', 'cable_machine']);
      else if (n.includes('pulldown'))                           groups.push(['lat_pulldown', 'cable_machine']);
      else if (n.includes('calf'))                               groups.push(['calf_machine', 'leg_press']);
      else if (n.includes('abduction') || n.includes('adduction') || n.includes('abductor') || n.includes('adductor')) groups.push(['hip_abduction_machine']);
      else if (n.includes('preacher'))                           groups.push(['preacher_curl_machine']);
      else if (n.includes('glute ham raise') || n.includes('reverse hyper')) groups.push(['ghd']);
      else                                                       groups.push(['__unknown_machine__']);
      return groups;
    }

    default: {
      // bodyweight / unknown
      if (n.includes('pull-up') || n.includes('pull up') || n.includes('pullup') || n.includes('chin-up') || n.includes('chin up')) {
        groups.push(['pull_up_bar']);
      } else if (n.includes('bench dip')) {
        groups.push(['flat_bench', 'adjustable_bench']);
      } else if (n.includes('dip')) {
        groups.push(['dip_bar']);
      } else if (n.includes('inverted row')) {
        groups.push(['squat_rack', 'smith_machine']);
      } else if (n.includes('band')) {
        groups.push(['resistance_bands']);
      } else if (n.includes('ab wheel') || n.includes('ab roller')) {
        groups.push(['ab_wheel']);
      } else if (n.includes('chin')) {
        // Broader than the 'chin-up'/'chin up' test above, which missed
        // "Gorilla Chin/Crunch" and "Gironda Sternum Chins" — both hang from a
        // bar and both were being offered to users who own nothing.
        groups.push(['pull_up_bar']);
      } else if (n.includes('dumbbell') || n.includes('kettlebell')) {
        // The equipment column defaults to 'bodyweight' for any value the
        // importer does not recognise, which is how "Close-Grip Push-Up off of
        // a Dumbbell" became a no-equipment exercise.
        groups.push(n.includes('kettlebell') ? ['kettlebells'] : ['dumbbells']);
      } else if (
        n.includes('exercise ball') || n.includes('stability ball')
        || n.includes('swiss ball') || n.includes('medicine ball')
        || n.includes('balance board') || n.includes('bosu')
        || n.includes('battling rope') || n.includes('battle rope')
      ) {
        // Gear the catalog does not track. Rather than invent an item the
        // intake never asks about, treat it the way unknown machines are
        // treated: available only to someone who clearly has a full facility.
        groups.push(['__unknown_machine__']);
      } else if (
        n.includes('bench') && !n.includes('no hyperextension bench')
      ) {
        // Any remaining bodyweight-labelled movement that names a bench really
        // does need one — "Flat Bench Leg Pull-In", "Flat Bench Lying Leg
        // Raise". The 'bench dip' case is handled above, and the "with no
        // hyperextension bench" variant is explicitly floor-based.
        groups.push(['flat_bench', 'adjustable_bench']);
      } else if (
        n.includes('back extension') || n.includes('ghd')
        || (n.includes('hyperextension') && !n.includes('no hyperextension'))
        || (n.includes('glute ham raise') && !n.includes('natural'))
      ) {
        // "Natural" GHR and "…with no hyperextension bench" variants are floor-based
        groups.push(['ghd']);
      }
      return groups;
    }
  }
}

/**
 * True if the user's owned items satisfy every requirement group.
 * Unknown machines are allowed only when the user owns most of the machine
 * catalog (proxy for "full commercial gym").
 */
export function fitsOwnedItems(name: string, storedEquip: string | null | undefined, owned: Set<string>): boolean {
  const ownedMachines = EQUIPMENT_CATALOG
    .filter(i => i.category === 'machines' && owned.has(i.id)).length;
  const fullGym = ownedMachines >= MACHINE_COUNT - 2;

  return requiredItems(name, storedEquip).every(group => {
    if (group.includes('__unknown_machine__')) return fullGym;
    return group.some(item => owned.has(item));
  });
}
