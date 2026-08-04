/**
 * Progression engine — the part that makes the coach actually coach.
 *
 * Strategy: double progression, autoregulated by the 1–5 difficulty rating.
 *
 *   1. No history            → target repRangeMin, weight 0 (user establishes a baseline)
 *   2. All sets ≥ repRangeMax
 *      and rating ≤ 4        → ADD WEIGHT (+10 lb lower-body compounds, +5 lb else),
 *                              reset target reps to repRangeMin
 *   3. Rated 5 ("Max") and
 *      missed repRangeMin    → BACK OFF ~10% and rebuild
 *   4. Otherwise             → same weight, target = (worst set + 1 rep), capped at repRangeMax
 *
 * Weight suggestions are rounded to the nearest 5 lbs.
 */

import { db } from './client';
import { sets, exercisesInSession, sessions } from './schema';
import { eq, and, isNotNull, desc } from 'drizzle-orm';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface LastPerformance {
  weight: number;         // heaviest weight used across done sets
  reps:   number[];       // reps of each done set, in order
  rating: number | null;  // 1–5 difficulty rating, if given
  note:   string | null;  // user's end-of-exercise note
  startedAt: number;      // session start (ms) — for layoff detection
}

// Notes that should stop load escalation until the user sorts it out
const PAIN_RE = /\b(pain|painful|hurt|hurts|sharp|tweak|tweaked|pinch|sting)\b/i;
// Notes that say the load was too easy — explicit feedback beats waiting for
// the rep range to top out (only honored when the floor was actually hit)
const LIGHT_RE = /too (light|easy)|felt (really |pretty |very )?(light|easy)|way too easy/i;

export interface Progression {
  weight:      number;         // suggested working weight (0 = no baseline yet)
  targetReps:  number;         // ghost rep target for each set
  lastSummary: string | null;  // e.g. "135 lbs × 8, 8, 7 · Hard"
  coachNote:   string | null;  // e.g. "+5 lbs — you topped the rep range last time"
}

const RATING_WORD: Record<number, string> = {
  1: 'Easy', 2: 'Light', 3: 'Solid', 4: 'Hard', 5: 'Max',
};

// Lower-body compound movements progress in bigger jumps
const BIG_JUMP_MOVEMENTS = new Set([
  'mv_squat', 'mv_hip_hinge', 'mv_hip_thrust', 'mv_lunge',
]);

function round5(w: number): number {
  return Math.max(0, Math.round(w / 5) * 5);
}

// ---------------------------------------------------------------------------
// Last performance lookup
// ---------------------------------------------------------------------------

/**
 * Returns the user's most recent performances of this variation (newest
 * first), up to `limit` completed sessions.
 */
export async function getRecentPerformances(variationId: string, limit = 2): Promise<LastPerformance[]> {
  const eisRows = await db
    .select({
      eisId:     exercisesInSession.id,
      rating:    exercisesInSession.difficultyRating,
      note:      exercisesInSession.note,
      startedAt: sessions.startedAt,
    })
    .from(exercisesInSession)
    .innerJoin(sessions, eq(exercisesInSession.sessionId, sessions.id))
    .where(
      and(
        eq(exercisesInSession.variationId, variationId),
        isNotNull(sessions.completedAt),
      ),
    )
    .orderBy(desc(sessions.startedAt))
    .limit(limit);

  const out: LastPerformance[] = [];
  for (const eis of eisRows) {
    const setRows = await db
      .select({
        orderIndex:   sets.orderIndex,
        actualWeight: sets.actualWeight,
        actualReps:   sets.actualReps,
      })
      .from(sets)
      .where(eq(sets.exerciseInSessionId, eis.eisId));

    const done = setRows
      .filter(s => s.actualWeight != null && s.actualReps != null)
      .sort((a, b) => a.orderIndex - b.orderIndex);
    if (done.length === 0) continue;

    out.push({
      weight: Math.max(...done.map(s => s.actualWeight!)),
      reps:   done.map(s => s.actualReps!),
      rating: eis.rating ?? null,
      note:   eis.note ?? null,
      startedAt: eis.startedAt instanceof Date ? eis.startedAt.getTime() : Number(eis.startedAt),
    });
  }
  return out;
}

/** Most recent single performance, or null. */
export async function getLastPerformance(variationId: string): Promise<LastPerformance | null> {
  return (await getRecentPerformances(variationId, 1))[0] ?? null;
}

// ---------------------------------------------------------------------------
// Progression decision (pure — easy to unit test)
// ---------------------------------------------------------------------------

export interface ProgressionOpts {
  daysSinceLast?: number | null;  // for layoff detection
  experience?:    string | null;  // beginners get linear (per-session) progression
}

export function calcProgression(
  last:        LastPerformance | null,
  repRangeMin: number,
  repRangeMax: number,
  movementId:  string,
  baselineWeight?: number | null,
  prev?:       LastPerformance | null,
  opts?:       ProgressionOpts,
): Progression {
  if (!last || last.reps.length === 0) {
    const baseline = baselineWeight && baselineWeight > 0 ? round5(baselineWeight) : 0;
    return {
      weight:      baseline,
      targetReps:  repRangeMin,
      lastSummary: null,
      coachNote:   baseline > 0
        ? 'Starting from your intake baseline — adjust freely'
        : null,
    };
  }

  const ratingWord  = last.rating != null ? ` · ${RATING_WORD[last.rating] ?? ''}` : '';
  const lastSummary = `${last.weight} lbs × ${last.reps.join(', ')}${ratingWord}`;
  const worstSet    = Math.min(...last.reps);
  const allAtTop    = last.reps.every(r => r >= repRangeMax);
  const jump        = BIG_JUMP_MOVEMENTS.has(movementId) ? 10 : 5;

  // ── Rule 1b: pain note → never escalate onto a flagged joint ─────────────
  if (last.note && PAIN_RE.test(last.note)) {
    return {
      weight:      last.weight,
      targetReps:  Math.min(Math.max(worstSet, repRangeMin), repRangeMax),
      lastSummary,
      coachNote:   'Your last note mentioned pain — holding the load. Consider swapping this exercise, and see a professional if it persists.',
    };
  }

  // ── Rule 1c: layoff → ease back in, don't resume where you left off ──────
  const gap = opts?.daysSinceLast ?? null;
  if (gap != null && gap >= 21 && last.weight > 0) {
    const eased = Math.min(round5(last.weight * 0.9), last.weight - 5);
    return {
      weight:      Math.max(0, eased),
      targetReps:  repRangeMin,
      lastSummary,
      coachNote:   'First session back after a break — starting ~10% lighter to ease in',
    };
  }
  if (gap != null && gap >= 14) {
    return {
      weight:      last.weight,
      targetReps:  repRangeMin,
      lastSummary,
      coachNote:   'Welcome back — matching your last loads before we progress again',
    };
  }

  // ── Rule 1d: "felt too light" note + floor met → don't make them wait ────
  if (
    last.note && LIGHT_RE.test(last.note) && !PAIN_RE.test(last.note) &&
    worstSet >= repRangeMin && last.weight > 0
  ) {
    return {
      weight:      round5(last.weight + jump),
      targetReps:  repRangeMin,
      lastSummary,
      coachNote:   `+${jump} lbs — you said it felt light, so let's move`,
    };
  }

  // ── Rule 2: topped the range → add weight ─────────────────────────────────
  // Objective evidence (every set at the range ceiling) outranks the
  // subjective rating — anxious raters who call everything "Max" would
  // otherwise never progress and yo-yo into deloads.
  if (allAtTop) {
    // Bodyweight / unloaded work: never prescribe "+10 lbs from 0".
    // Progress reps instead and nudge toward loading or a harder variation.
    if (last.weight === 0) {
      return {
        weight:      0,
        targetReps:  repRangeMax,
        lastSummary,
        coachNote:   'Topped the range at bodyweight — add load or try a harder variation',
      };
    }
    return {
      weight:      round5(last.weight + jump),
      targetReps:  repRangeMin,
      lastSummary,
      coachNote:   last.rating === 5
        ? `+${jump} lbs — hard or not, you topped the range. Trust the reps.`
        : `+${jump} lbs — you topped the rep range last time`,
    };
  }

  // ── Rule 2a: reported RIR well above target → the load is too light ──────
  // Rating 1 ("5+ left") or 2 ("4 left") while still hitting the rep floor
  // means they finished further from failure than prescribed. Add load rather
  // than waiting for the rep range to top out.
  if (
    last.rating != null && last.rating <= 2 &&
    worstSet >= repRangeMin && last.weight > 0
  ) {
    return {
      weight:      round5(last.weight + jump),
      targetReps:  repRangeMin,
      lastSummary,
      coachNote:   `+${jump} lbs — you finished with reps to spare`,
    };
  }

  // ── Rule 2b: beginner linear progression — novices add load per session ──
  if (
    opts?.experience === 'beginner' && last.weight > 0 &&
    worstSet >= repRangeMin && (last.rating == null || last.rating <= 3)
  ) {
    return {
      weight:      round5(last.weight + jump),
      targetReps:  repRangeMin,
      lastSummary,
      coachNote:   `+${jump} lbs — newbie gains, ride them while they last`,
    };
  }

  // ── Rule 3b: stall — two max-effort sessions with no rep progress at the
  //    same weight → deload ~10% and rebuild momentum ────────────────────────
  if (
    last.rating === 5 && prev?.rating === 5 &&
    prev.weight === last.weight &&
    Math.min(...last.reps) <= Math.min(...prev.reps)
  ) {
    // Gentle step back (~5%): enough to break the grind, small enough that
    // normal +5/+10 jumps recover it — a 10% drop here outpaces progression
    // and traps chronic hard-raters in a downward spiral.
    const backedOff = round5(last.weight * 0.95);
    const weight = backedOff >= last.weight ? Math.max(0, last.weight - 5) : backedOff;
    return {
      weight,
      targetReps:  repRangeMin,
      lastSummary,
      coachNote:   'Two max-effort sessions without progress — stepping back ~5% to rebuild',
    };
  }

  // ── Rule 3: maxed out and missed the bottom of the range → back off ──────
  // Missing by ONE rep isn't a deload — consolidate at this weight. Repeated
  // −10% drops after +5 jumps net a downward spiral for hard raters.
  if (last.rating === 5 && worstSet < repRangeMin) {
    if (worstSet >= repRangeMin - 1) {
      return {
        weight:      last.weight,
        targetReps:  repRangeMin,
        lastSummary,
        coachNote:   'Just under the floor — consolidating here until every set hits it',
      };
    }
    const backedOff = round5(last.weight * 0.9);
    // Guard: never suggest the same or higher weight after a back-off round
    const weight = backedOff >= last.weight ? Math.max(0, last.weight - 5) : backedOff;
    return {
      weight,
      targetReps:  repRangeMin,
      lastSummary,
      coachNote:   'Backing off ~10% — last time was a grind. Rebuild from here.',
    };
  }

  // ── Rule 4: default — same weight, chase one more rep ────────────────────
  const targetReps = Math.min(Math.max(worstSet + 1, repRangeMin), repRangeMax);
  return {
    weight:      last.weight,
    targetReps,
    lastSummary,
    coachNote:   targetReps > worstSet
      ? `Same weight — aim for ${targetReps} reps every set`
      : null,
  };
}

// ---------------------------------------------------------------------------
// Convenience wrapper
// ---------------------------------------------------------------------------

export async function getProgression(
  variationId: string,
  repRangeMin: number,
  repRangeMax: number,
  movementId:  string,
  baselineWeight?: number | null,
  experience?: string | null,
): Promise<Progression> {
  const [last, prev] = await getRecentPerformances(variationId, 2);
  const daysSinceLast = last ? (Date.now() - last.startedAt) / 86_400_000 : null;
  return calcProgression(last ?? null, repRangeMin, repRangeMax, movementId, baselineWeight, prev ?? null, {
    daysSinceLast,
    experience,
  });
}

// ---------------------------------------------------------------------------
// Baseline seeding — estimate a starting weight from the intake lifts.
// The numbers the user gave are BARBELL working weights, so estimates only
// apply to barbell variations; everything else starts at 0 (user calibrates).
// ---------------------------------------------------------------------------

const BASELINE_RATIOS: Record<string, { lift: 'squat' | 'bench' | 'deadlift'; ratio: number }> = {
  mv_squat:        { lift: 'squat',    ratio: 1.0  },
  mv_hip_hinge:    { lift: 'deadlift', ratio: 1.0  },
  mv_hip_thrust:   { lift: 'deadlift', ratio: 0.9  },
  mv_horiz_push:   { lift: 'bench',    ratio: 1.0  },
  mv_incline_push: { lift: 'bench',    ratio: 0.85 },
  mv_vert_push:    { lift: 'bench',    ratio: 0.65 },
  mv_horiz_pull:   { lift: 'bench',    ratio: 0.95 },
};

export function baselineFor(
  movementId:    string,
  variationName: string,
  baselines: { squat: number | null; bench: number | null; deadlift: number | null },
): number | null {
  if (!variationName.toLowerCase().includes('barbell')) return null;
  const map = BASELINE_RATIOS[movementId];
  if (!map) return null;
  const base = baselines[map.lift];
  if (!base || base <= 0) return null;
  return base * map.ratio;
}
