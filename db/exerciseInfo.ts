/**
 * Exercise how-to lookup — instructions + demo images from the bundled
 * free-exercise-db JSON. No DB round-trip: seeded variation ids are
 * "fe_<sourceId>", so we index the bundled JSON lazily and look up directly.
 *
 * Images are served from the free-exercise-db GitHub CDN (public domain).
 * Hand-authored supplements ("v_") and customs ("cu_") have no entry — the
 * UI hides the info button for those.
 */

interface FreeExercise {
  id: string;
  name: string;
  level: string;
  instructions: string[];
  images: string[];
}

export interface ExerciseInfo {
  name: string;
  level: string;          // beginner | intermediate | expert
  instructions: string[]; // ordered steps
  imageUrls: string[];    // remote demo images (0-2)
}

const IMAGE_BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';

let index: Map<string, FreeExercise> | null = null;

function buildIndex(): Map<string, FreeExercise> {
  const raw: FreeExercise[] = require('../assets/data/free-exercise-db.json');
  const m = new Map<string, FreeExercise>();
  for (const ex of raw) m.set(`fe_${ex.id}`, ex);
  return m;
}

/**
 * Builds a YouTube search query that reliably matches the exercise.
 * Dataset names carry qualifiers that hurt search ("- Medium Grip",
 * "(Bridge)") — strip them, keep the core movement, and anchor with
 * "exercise proper form" (verified to surface matching form videos,
 * including the companion videos for this exact dataset).
 */
export function videoSearchQuery(exerciseName: string): string {
  const core = exerciseName
    .replace(/\s*\(.*?\)\s*/g, ' ')  // "(Bridge)", "(AKA ...)" qualifiers
    .replace(/\s+-\s+.*$/, '')       // " - Medium Grip", " - With Bands" suffixes
    .replace(/\s+/g, ' ')
    .trim();
  return `${core} exercise proper form`;
}

/**
 * Hand-written how-tos for the app's supplement exercises ("v_" ids) — the
 * dataset doesn't cover them, and every programmable exercise should have
 * instructions. No photos; the YouTube button covers the visual.
 */
const SUPPLEMENT_INFO: Record<string, { name: string; level: string; instructions: string[] }> = {
  v_hack_squat_machine: { name: 'Hack Squat Machine', level: 'beginner', instructions: [
    'Set your shoulders under the pads, back flat against the backrest, feet shoulder-width on the platform.',
    'Release the safeties and lower under control until your thighs reach at least parallel.',
    'Drive through your whole foot to stand, stopping just short of locking the knees.',
  ]},
  v_hip_thrust_machine: { name: 'Hip Thrust Machine', level: 'beginner', instructions: [
    'Sit with your upper back on the pad and the belt or pad secured across your hips.',
    'Drive through your heels and squeeze your glutes until your hips are fully extended — body straight from knees to shoulders.',
    'Lower under control and repeat without bouncing at the bottom.',
  ]},
  v_lat_pulldown_machine: { name: 'Lat Pulldown Machine', level: 'beginner', instructions: [
    'Secure your thighs under the pads and grip the handles slightly wider than shoulder-width.',
    'Pull the handles down to your upper chest, driving your elbows down and back.',
    'Control the weight back up until your arms are fully extended — no jerking.',
  ]},
  v_hip_abduction_machine: { name: 'Hip Abduction Machine', level: 'beginner', instructions: [
    'Sit tall with the pads against the outside of your knees.',
    'Press your legs apart as far as comfortable, pausing briefly at the widest point.',
    'Return under control without letting the stack slam.',
  ]},
  v_hip_adduction_machine: { name: 'Hip Adduction Machine', level: 'beginner', instructions: [
    'Sit tall with the pads against the inside of your knees, legs starting apart.',
    'Squeeze your legs together smoothly, pausing at the midpoint.',
    'Return under control to the start position.',
  ]},
  v_seated_row_machine: { name: 'Seated Row Machine', level: 'beginner', instructions: [
    'Sit with your chest against the pad (or torso upright), feet planted, and grip the handles.',
    'Pull the handles to your torso, squeezing your shoulder blades together.',
    'Extend your arms under control without letting your shoulders roll forward.',
  ]},
  v_assisted_pullup: { name: 'Assisted Pull-Up Machine', level: 'beginner', instructions: [
    'Set the assistance weight — more weight means more help. Kneel or stand on the platform and grip the bar.',
    'Pull until your chin passes the bar, driving your elbows down.',
    'Lower under full control until your arms are straight.',
  ]},
  v_pec_deck: { name: 'Pec Deck / Chest Fly Machine', level: 'beginner', instructions: [
    'Sit with your back flat on the pad, forearms or hands on the pads at chest height.',
    'Bring the pads together in front of your chest with a slight elbow bend, squeezing your chest.',
    'Open back up under control until you feel a stretch — not strain — across your chest.',
  ]},
  v_cable_kickback: { name: 'Cable Glute Kickback', level: 'beginner', instructions: [
    'Attach an ankle cuff, face the machine, and hinge slightly forward holding the frame.',
    'Kick the working leg straight back and slightly up, squeezing the glute at the top.',
    'Return under control without letting the stack touch down between reps.',
  ]},
  v_smith_hip_thrust: { name: 'Smith Machine Hip Thrust', level: 'intermediate', instructions: [
    'Sit with your upper back on a bench, the padded bar across your hips.',
    'Unrack, then drive through your heels until hips are fully extended, squeezing hard at the top.',
    'Lower under control and repeat; re-rack by rotating the bar onto the hooks.',
  ]},
  v_cable_lateral_raise_standing: { name: 'Cable Lateral Raise', level: 'beginner', instructions: [
    'Stand side-on to a low pulley, handle in the far hand, arm across your body.',
    'Raise the arm out to the side to shoulder height with a soft elbow.',
    'Lower slowly — the cable keeps tension all the way down; use it.',
  ]},
  v_bw_walking_lunge: { name: 'Bodyweight Walking Lunge', level: 'beginner', instructions: [
    'Step forward into a long stride and lower until both knees reach ~90 degrees.',
    'Drive through the front heel to rise, bringing the back foot through into the next stride.',
    'Keep your torso tall and knees tracking over toes. Reps count per leg.',
  ]},
  v_bw_split_squat: { name: 'Bodyweight Split Squat', level: 'beginner', instructions: [
    'Take a staggered stance, one foot forward, one back, hips square.',
    'Lower straight down until the back knee hovers just above the floor.',
    'Drive through the front heel to stand. Finish all reps, then switch legs.',
  ]},
  v_single_leg_calf_raise: { name: 'Single-Leg Calf Raise', level: 'beginner', instructions: [
    'Stand on one foot on a step with the heel hanging off; hold something for balance.',
    'Rise as high as possible onto the ball of your foot, pausing at the top.',
    'Lower until you feel a deep calf stretch. Reps count per leg.',
  ]},
  v_nordic_curl: { name: 'Nordic Hamstring Curl', level: 'expert', instructions: [
    'Kneel with your ankles anchored (partner, bar, or pad) and body upright.',
    'Lower your torso toward the floor as slowly as possible using your hamstrings.',
    'Catch yourself with your hands, push back lightly, and pull with the hamstrings to return.',
  ]},
  v_sissy_squat: { name: 'Sissy Squat', level: 'intermediate', instructions: [
    'Stand tall holding support, rise onto the balls of your feet.',
    'Bend your knees forward while leaning your torso back in one straight line, lowering as far as comfortable.',
    'Drive the knees back to return. Skip this one if it aggravates your knees.',
  ]},
  v_inverted_row: { name: 'Inverted Row', level: 'beginner', instructions: [
    'Set a bar at waist height, hang beneath it with a straight body, heels on the floor.',
    'Pull your chest to the bar, squeezing your shoulder blades.',
    'Lower under control. Raise the bar height to make it easier, lower to make it harder.',
  ]},
  v_db_leg_curl: { name: 'Dumbbell Leg Curl', level: 'intermediate', instructions: [
    'Lie face down on a bench with a dumbbell held between your feet.',
    'Curl your heels toward your glutes under control.',
    'Lower slowly without letting the dumbbell pull your legs down fast.',
  ]},
  v_band_row: { name: 'Resistance Band Row', level: 'beginner', instructions: [
    'Anchor the band at chest height (or loop it around your feet, seated).',
    'Row the handles to your torso, squeezing your shoulder blades together.',
    'Return under control, keeping tension on the band the whole way.',
  ]},
  v_band_lateral_raise: { name: 'Resistance Band Lateral Raise', level: 'beginner', instructions: [
    'Stand on the band, handles at your sides.',
    'Raise both arms out to shoulder height with soft elbows.',
    'Lower slowly against the band\'s pull.',
  ]},
  v_band_face_pull: { name: 'Resistance Band Face Pull', level: 'beginner', instructions: [
    'Anchor the band at face height and step back until it\'s taut.',
    'Pull toward your face, elbows high and wide, squeezing your rear delts.',
    'Return under control, keeping your shoulders down away from your ears.',
  ]},
  v_band_curl: { name: 'Resistance Band Curl', level: 'beginner', instructions: [
    'Stand on the band, handles in hand, elbows pinned to your sides.',
    'Curl to shoulder height, squeezing your biceps at the top.',
    'Lower slowly — the band pulls fastest at the bottom, so control it.',
  ]},
};

/** Returns how-to info for a variation, or null (customs only). */
export function getExerciseInfo(variationId: string): ExerciseInfo | null {
  if (variationId.startsWith('v_')) {
    const s = SUPPLEMENT_INFO[variationId];
    return s ? { ...s, imageUrls: [] } : null;
  }
  if (!variationId.startsWith('fe_')) return null;
  index ??= buildIndex();
  const ex = index.get(variationId);
  if (!ex) return null;
  return {
    name:         ex.name,
    level:        ex.level,
    instructions: ex.instructions ?? [],
    imageUrls:    (ex.images ?? []).slice(0, 2).map(p => IMAGE_BASE + p),
  };
}
