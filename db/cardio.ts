/**
 * Cardio prescription — the coach picks a modality and a duration, the user
 * does it (or doesn't) and can log what actually happened. There is no
 * progression engine here by design: cardio is programmed sensibly and
 * tracked, not autoregulated like the lifts.
 *
 * ── The interference effect ────────────────────────────────────────────────
 * Endurance work done alongside lifting can blunt strength and hypertrophy.
 * The meta-analytic picture is specific enough to program around:
 *
 *  1. MODALITY. Running produces significant decrements in both hypertrophy
 *     and strength; cycling does not. The usual explanation is the eccentric
 *     loading and greater muscle damage of running. → bias away from running
 *     when lifting adaptations are the priority.
 *
 *  2. BODY PART. Interference is largely local: decrements show up in the
 *     LOWER body, not the upper, after lower-body-dominant endurance work.
 *     → after an upper-body session, modality barely matters. After legs, it
 *     matters a lot.
 *
 *  3. ORDER. Lifting before cardio beats the reverse for lower-body dynamic
 *     strength (~6.9% difference). If cardio must come first, separate the
 *     two by 3+ hours. → we always place cardio after the lift.
 *
 *  4. DOSE. Frequency and duration of endurance work correlate negatively
 *     with strength, hypertrophy, and power gains. → a WEEKLY dose per goal is
 *     divided across the user's training days and capped per session. Stable for
 *     any given user; see WEEKLY_TARGET_MIN below for the derivation and sources.
 *
 * Health floor: WHO recommends 150-300 min/week moderate or 75-150 min/week
 * vigorous. General fitness targets 150; fat loss targets ACSM's 250. Strength
 * and hypertrophy are deliberately dosed BELOW the health floor because for
 * those goals the lifting is the point — the app says so rather than implying
 * the guideline is met.
 *
 * See EVIDENCE.md for sources and the divergences we chose knowingly.
 */

export type CardioIntensity = 'easy' | 'moderate' | 'vigorous';

export interface CardioModality {
  id:         string;
  label:      string;
  /** Equipment item ids — any one satisfies it. */
  needs:      string[];
  /** How much this taxes the legs. Drives post-leg-day avoidance. */
  legImpact:  'low' | 'medium' | 'high';
  /** True for running-type work, the modality with the clearest interference. */
  isRunning:  boolean;
}

export const CARDIO_MODALITIES: CardioModality[] = [
  { id: 'walk_incline', label: 'Incline walk',      needs: ['treadmill', 'outdoor'],   legImpact: 'low',    isRunning: false },
  { id: 'cycle',        label: 'Cycling',           needs: ['stationary_bike', 'outdoor'], legImpact: 'low', isRunning: false },
  { id: 'elliptical',   label: 'Elliptical',        needs: ['elliptical'],             legImpact: 'low',    isRunning: false },
  { id: 'row',          label: 'Rowing',            needs: ['rower'],                  legImpact: 'medium', isRunning: false },
  { id: 'stairs',       label: 'Stair climber',     needs: ['stair_climber', 'outdoor'], legImpact: 'high', isRunning: false },
  { id: 'jump_rope',    label: 'Jump rope',         needs: ['jump_rope'],              legImpact: 'high',   isRunning: false },
  { id: 'run',          label: 'Running',           needs: ['treadmill', 'outdoor'],   legImpact: 'high',   isRunning: true  },
  { id: 'brisk_walk',   label: 'Brisk walk',        needs: ['outdoor', 'treadmill'],   legImpact: 'low',    isRunning: false },
];

/**
 * ── Where the cardio minutes come from ─────────────────────────────────────
 *
 * Per-session minutes are NOT an arbitrary number per goal. They are a WEEKLY
 * dose divided across the days the user actually trains, then capped so a
 * single block never reaches the duration at which interference bites.
 *
 * Weekly targets, and where each comes from:
 *
 *   general      150 min/wk  WHO 2020 lower bound for adults (150-300 moderate).
 *                            This is the public-health floor, so the goal that
 *                            says "general fitness" targets it directly.
 *   fat_loss     250 min/wk  ACSM position stand: 150-250 min/wk produces only
 *                            modest weight loss; >250 min/wk is associated with
 *                            clinically significant loss. Targets the threshold.
 *   hypertrophy   90 min/wk  Deliberately BELOW the WHO floor. Wilson et al.
 *                            found endurance duration and frequency correlate
 *                            negatively with hypertrophy (r = -0.29 to -0.75 for
 *                            duration). For this goal the lifting is the point,
 *                            so cardio is dosed for baseline health, not fitness.
 *   strength      75 min/wk  Lowest of all. Matches WHO's vigorous-intensity
 *                            lower bound (75 min/wk) and keeps interference —
 *                            worst for strength and power — to a minimum.
 *
 * Per-session caps reflect how much interference each goal can tolerate. Wilson
 * et al. found negative strength outcomes emerging beyond roughly 30-45 min per
 * endurance session, so every cap sits at or below that band, tightest where
 * lifting adaptations matter most.
 *
 * HONEST LIMITATION: strength and hypertrophy users are given less cardio than
 * WHO recommends for health. That is a deliberate trade in favour of the goal
 * they chose, and it assumes daily living activity covers the remainder. The
 * app should not claim these users are meeting the public-health guideline.
 * See EVIDENCE.md.
 */
const WEEKLY_TARGET_MIN: Record<string, number> = {
  strength:     75,
  hypertrophy:  90,
  general:     150,
  fat_loss:    250,
};

/** Per-session ceiling by goal — how much interference the goal can absorb. */
const SESSION_CAP_MIN: Record<string, number> = {
  strength:    20,
  hypertrophy: 25,
  general:     30,
  fat_loss:    35,
};

const SESSION_FLOOR_MIN = 10;

/**
 * Minutes this user's cardio will take, every session.
 *
 * Stable for a given user — their goal and training frequency don't change
 * between sessions, so the number doesn't either. A 3-day lifter gets longer
 * blocks than a 6-day lifter because they are splitting the same weekly dose
 * across fewer days.
 *
 * Exported because the session-time budget needs the same number the
 * prescription will use — computing it twice with different rules is how the
 * two silently drift apart.
 */
export function cardioMinutesFor(
  goal: string,
  override: number | null,
  isDeload: boolean,
  daysPerWeek: number | null = null,
): number {
  if (override != null) {
    return isDeload ? Math.max(10, Math.round(override * 0.6)) : override;
  }

  const weekly = WEEKLY_TARGET_MIN[goal] ?? WEEKLY_TARGET_MIN.general;
  const cap    = SESSION_CAP_MIN[goal]   ?? SESSION_CAP_MIN.general;
  const days   = daysPerWeek && daysPerWeek > 0 ? daysPerWeek : 4;

  const raw = weekly / days;
  const rounded = Math.round(raw / 5) * 5;
  const base = Math.max(SESSION_FLOOR_MIN, Math.min(cap, rounded));

  return isDeload ? Math.max(10, Math.round(base * 0.6)) : base;
}

/** Weekly cardio this prescription adds up to — for showing against guidelines. */
export function weeklyCardioTarget(goal: string, override: number | null, daysPerWeek: number | null): number {
  return cardioMinutesFor(goal, override, false, daysPerWeek) * (daysPerWeek ?? 4);
}

/** The public-health reference points, for honest reporting in the UI. */
export const WHO_WEEKLY_MODERATE_MIN_LOW = 150;
export const ACSM_WEIGHT_LOSS_MIN        = 250;

export const LIFTING_FLOOR_MIN = 25;

/**
 * The shortest cardio block worth prescribing in a session.
 *
 * Note the 2018 US Physical Activity Guidelines REMOVED the old 10-minute
 * minimum bout rule — any length of activity counts toward weekly totals. So a
 * 5-minute block is not literally worthless.
 *
 * But that finding is about accumulating incidental activity across a day, not
 * about what a coach should prescribe. No trainer handed "30 minutes total, wants
 * lifting and cardio" would answer "lift 25, cardio 5." They would say the two
 * don't both fit today, and move the cardio to a day that has room. Below this
 * threshold the app does the same thing rather than emitting a token number that
 * satisfies the arithmetic and fails the user.
 */
export const MEANINGFUL_CARDIO_MIN = 10;

/**
 * Cardio minutes AFTER honouring a "keep it inside my time" choice.
 *
 * The lifting floor and the user's total can conflict: 30 minutes total with a
 * 25-minute floor leaves only 5 for cardio. When that happens the cardio gets
 * trimmed rather than the total being quietly exceeded — the user said 30
 * minutes, so 30 minutes is what they get. Cardio shrinking to 5 minutes is a
 * visible, honest consequence; a session that secretly runs 50 is not.
 */
export function cardioMinutesInBudget(profile: {
  sessionMinutes?: number | null;
  cardioEnabled?: boolean;
  cardioPlacement?: string | null;
  cardioMinutes?: number | null;
  goal?: string | null;
  daysPerWeek?: number | null;
}, isDeload: boolean): number {
  const want = cardioMinutesFor(profile.goal ?? 'general', profile.cardioMinutes ?? null, isDeload, profile.daysPerWeek ?? null);
  if (profile.cardioPlacement !== 'finisher_within') return want;

  const budget = profile.sessionMinutes ?? null;
  if (budget == null) return want;

  const room = budget - LIFTING_FLOOR_MIN;
  // 0 means "not viable in this session" — the caller moves cardio to an off
  // day rather than prescribing a token block.
  if (room < MEANINGFUL_CARDIO_MIN) return 0;
  return Math.min(want, room);
}

/**
 * True when the user asked for cardio inside their session but the session is
 * too short to hold a real block. Their cardio moves to their off days.
 */
export function cardioNeedsOwnDay(profile: {
  sessionMinutes?: number | null;
  cardioEnabled?: boolean;
  cardioPlacement?: string | null;
  cardioMinutes?: number | null;
  goal?: string | null;
  daysPerWeek?: number | null;
}): boolean {
  if (!profile.cardioEnabled) return false;
  if (profile.cardioPlacement !== 'finisher_within') return false;
  return cardioMinutesInBudget(profile, false) === 0;
}

/**
 * How many minutes are actually available for LIFTING.
 *
 * The time the user gave at intake is their session budget. Whether cardio
 * comes out of it is their call, because it is a question about their life and
 * not about training:
 *
 *   'finisher'        → cardio is added on top. 60 min of lifting + 15 of cardio.
 *   'finisher_within' → cardio comes out of the budget. 45 of lifting + 15 of
 *                       cardio = the 60 they said they had.
 *
 * A floor of 25 min keeps a long cardio block from starving the lifting to
 * nothing — below that there is no session left to program.
 */
export function liftingMinutes(profile: {
  sessionMinutes?: number | null;
  cardioEnabled?: boolean;
  cardioPlacement?: string | null;
  cardioMinutes?: number | null;
  goal?: string | null;
  daysPerWeek?: number | null;
}): number | null {
  const budget = profile.sessionMinutes ?? null;
  if (budget == null) return null;                       // no budget = no cap
  if (!profile.cardioEnabled) return budget;
  if (profile.cardioPlacement !== 'finisher_within') return budget;

  const cardio = cardioMinutesFor(profile.goal ?? 'general', profile.cardioMinutes ?? null, false, profile.daysPerWeek ?? null);
  return Math.max(LIFTING_FLOOR_MIN, budget - cardio);
}

export interface CardioPrescription {
  modalityId: string;
  label:      string;
  minutes:    number;
  intensity:  CardioIntensity;
  rationale:  string;
  /** Weekly total and, where relevant, the honest gap to the guideline. */
  weeklyNote: string | null;
}

/**
 * State the weekly total and admit the shortfall where one exists.
 *
 * The per-session cap means a fat-loss user cannot reach ACSM's 250 min/wk from
 * gym finishers alone (6 days x 35 = 210), and lifting-focused goals are under
 * the WHO floor by design. Rather than quietly under-delivering against a
 * guideline the app cites, it says so and points at activity outside training.
 */
function weeklyNoteFor(goal: string, override: number | null, daysPerWeek: number | null): string | null {
  const days = daysPerWeek && daysPerWeek > 0 ? daysPerWeek : null;
  if (!days) return null;
  const weekly = weeklyCardioTarget(goal, override, days);

  if (goal === 'fat_loss') {
    const gap = ACSM_WEIGHT_LOSS_MIN - weekly;
    return gap > 0
      ? `${weekly} min/week from training. Research links 250+ min/week to meaningful fat loss — walking on off days closes the gap.`
      : `${weekly} min/week — in the range associated with meaningful fat loss.`;
  }

  if (goal === 'general') {
    const gap = WHO_WEEKLY_MODERATE_MIN_LOW - weekly;
    return gap > 0
      ? `${weekly} min/week from training. Health guidelines suggest 150 — about ${gap} more minutes of walking a week covers it.`
      : `${weekly} min/week — meets the 150 min/week health guideline.`;
  }

  // strength / hypertrophy: under the floor on purpose. Say why.
  return `${weekly} min/week — kept low on purpose so it doesn't cut into your lifting. Daily walking covers the rest.`;
}

export interface CardioContext {
  goal:            string;
  owned:           Set<string>;
  /** Does this session train legs? Drives modality avoidance. */
  trainsLegs:      boolean;
  liked:           Set<string>;   // modality ids the user enjoys
  disliked:        Set<string>;   // modality ids to avoid unless nothing else fits
  isDeload:        boolean;
  minutesOverride: number | null; // user's own duration from intake
  /** Most-recent-first modality ids, for variety. */
  recent:          string[];
  /** Modalities the user has swapped TO themselves — revealed preference. */
  favored:         Set<string>;
  /** Training days per week — the weekly cardio dose is split across these. */
  daysPerWeek:     number | null;
}

/**
 * Score a modality for this session. Higher is better; -Infinity = unusable.
 */
function score(m: CardioModality, ctx: CardioContext): number {
  // Must be doable with what they own
  if (!m.needs.some(n => ctx.owned.has(n))) return -Infinity;

  let s = 0;

  // Preference dominates — cardio nobody does is worth nothing
  if (ctx.liked.has(m.id))    s += 40;
  if (ctx.disliked.has(m.id)) s -= 60;

  // Interference: running is the clearest offender, and only really matters
  // when lifting adaptations are the goal.
  const liftingFocused = ctx.goal === 'strength' || ctx.goal === 'hypertrophy';
  if (m.isRunning && liftingFocused) s -= 25;

  // Body-part specificity: after training legs, spare the legs. After an
  // upper-body day the research says this barely matters, so no penalty.
  if (ctx.trainsLegs) {
    if (m.legImpact === 'high')   s -= 30;
    if (m.legImpact === 'medium') s -= 10;
  }

  // Fat loss benefits from higher energy expenditure, so the bias flips:
  // bigger, more demanding modalities are mildly preferred.
  if (ctx.goal === 'fat_loss' && m.legImpact !== 'low') s += 8;

  // Mild tiebreak toward low-impact defaults everyone can sustain
  if (m.legImpact === 'low') s += 5;

  // ── Variety ──────────────────────────────────────────────────────────────
  // Without this, every low-impact modality ties and the first one in the
  // array wins forever — the user gets prescribed the same thing every single
  // session. Penalise the most recent picks so the coach rotates through the
  // options that scored well rather than locking onto one.
  const since = (ctx.recent ?? []).indexOf(m.id);
  if (since === 0) s -= 22;   // did it last session
  if (since === 1) s -= 11;   // the one before

  // ── Revealed preference ──────────────────────────────────────────────────
  // If the user keeps swapping TO something, that is a stronger signal than
  // anything they ticked at intake. Weighted below an explicit dislike so a
  // stated "never this" still wins.
  if (ctx.favored?.has(m.id)) s += 25;

  return s;
}

export interface CardioOption {
  modalityId: string;
  label:      string;
  minutes:    number;
  /** Short, honest reason this is or isn't the coach's pick. */
  note:       string;
}

/**
 * Every modality the user can actually do, best first — for the swap sheet.
 * The coach's pick is simply the first entry.
 */
export function cardioOptions(ctx: CardioContext): CardioOption[] {
  const mins = cardioMinutesFor(ctx.goal, ctx.minutesOverride, ctx.isDeload, ctx.daysPerWeek);

  return CARDIO_MODALITIES
    .map(m => ({ m, s: score(m, ctx) }))
    .filter(x => x.s > -Infinity)
    .sort((a, b) => b.s - a.s)
    .map(({ m }) => ({
      modalityId: m.id,
      label:      m.label,
      minutes:    mins,
      note:       optionNote(m, ctx),
    }));
}

function optionNote(m: CardioModality, ctx: CardioContext): string {
  if (ctx.disliked.has(m.id))                     return 'You said you would rather not';
  if (ctx.favored?.has(m.id))                     return 'You pick this one a lot';
  if (ctx.recent?.[0] === m.id)                   return 'You did this last session';
  if (ctx.trainsLegs && m.legImpact === 'high')   return 'Hard on legs you just trained';
  if (ctx.trainsLegs && m.legImpact === 'medium') return 'Some leg overlap with today';
  if (m.isRunning && (ctx.goal === 'strength' || ctx.goal === 'hypertrophy')) {
    return 'Running interferes most with lifting gains';
  }
  if (m.legImpact === 'low')                      return 'Low impact, easy to recover from';
  return 'Good option today';
}

export function prescribeCardio(ctx: CardioContext): CardioPrescription | null {
  const ranked = CARDIO_MODALITIES
    .map(m => ({ m, s: score(m, ctx) }))
    .filter(x => x.s > -Infinity)
    .sort((a, b) => b.s - a.s);

  if (ranked.length === 0) return null;  // owns nothing at all — no prescription

  const pick = ranked[0].m;

  let minutes = cardioMinutesFor(ctx.goal, ctx.minutesOverride, false, ctx.daysPerWeek);
  let intensity: CardioIntensity = ctx.goal === 'fat_loss' ? 'moderate' : 'easy';

  // Deload weeks cut cardio too — the point is recovery, and cardio is load.
  // The reduction lives in cardioMinutesFor so every caller gets it.
  if (ctx.isDeload) {
    minutes   = cardioMinutesFor(ctx.goal, ctx.minutesOverride, true, ctx.daysPerWeek);
    intensity = 'easy';
  }

  return {
    modalityId: pick.id,
    label:      pick.label,
    minutes,
    intensity,
    rationale:  rationaleFor(pick, ctx, intensity),
    weeklyNote: weeklyNoteFor(ctx.goal, ctx.minutesOverride, ctx.daysPerWeek),
  };
}

function rationaleFor(m: CardioModality, ctx: CardioContext, intensity: CardioIntensity): string {
  if (ctx.isDeload)                                  return 'Cut back — this is a recovery week';
  if (ctx.favored?.has(m.id))                        return 'You keep choosing this one';
  if (ctx.liked.has(m.id))                           return 'You said you like this one';
  if (ctx.trainsLegs && m.legImpact === 'low')       return 'Low impact — your legs already worked today';
  if (ctx.goal === 'fat_loss')                       return 'Steady effort you can hold the whole time';
  if (ctx.goal === 'strength' || ctx.goal === 'hypertrophy') {
    return 'Kept short and easy so it does not eat into your lifting';
  }
  return intensity === 'easy' ? 'Easy pace — you should be able to hold a conversation' : 'Moderate, steady effort';
}

/** Weekly total, for showing progress against the WHO activity floor. */
export function weeklyCardioMinutes(sessions: Array<{ minutes: number }>): number {
  return sessions.reduce((sum, s) => sum + s.minutes, 0);
}

export const WHO_WEEKLY_MODERATE_MIN = 150;
