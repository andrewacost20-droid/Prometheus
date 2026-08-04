/**
 * Home screen data — today's session preview, weekly consistency, streak.
 */

import { db } from './client';
import { sessions } from './schema';
import { isNotNull } from 'drizzle-orm';
import { getNextSession } from './program';
import { getProgressHighlight, highlightSentence } from './progressHighlight';

export interface TodayPreview {
  sessionName:   string;
  exerciseCount: number;
  estMinutes:    number;   // lifting only
  cardioMinutes: number;   // 0 = none today
  cardioLabel:   string | null;
  /** "Bench is up 15 lbs in 6 weeks" — null when there's nothing honest to say. */
  progressNote:  string | null;
  exerciseNames: string[];  // first few, for the teaser line
  coachNote:     string;    // the coach ALWAYS has a plan for the day
  // Facts for the optional LLM voice (db/coachVoice.ts) — engine decisions only
  exerciseFacts: Array<{
    name: string; sets: number; targetReps: number; weight: number;
    lastSummary: string | null; coachNote: string | null;
  }>;
}

export interface WeekStats {
  doneThisWeek: number;   // completed workout days this calendar week
  streakWeeks:  number;   // consecutive weeks (incl. current) with ≥1 workout
}

/**
 * Preview of the next planned session, with a duration estimate and the
 * coach's daily brief. The brief's CONTENT comes from the real progression
 * engine (per-user decisions); phrasing rotates by day so it doesn't read
 * like the same canned line every session.
 */
export async function getTodayPreview(
  programId: string,
  week?: { done: number; target: number | null },
): Promise<TodayPreview | null> {
  const plan = await getNextSession(programId);
  if (!plan || plan.exercises.length === 0) return null;

  let estSec = 0;
  let totalSets = 0;
  for (const ex of plan.exercises) {
    estSec += 45 + ex.plannedSets * (40 + ex.restSeconds);
    totalSets += ex.plannedSets;
  }

  const daySeed = Math.floor(Date.now() / 86_400_000);
  const rotate = <T,>(arr: T[]): T => arr[daySeed % arr.length];

  const noted = plan.exercises.find(ex => ex.coachNote);
  const muscles = [...new Set(plan.exercises.map(ex => ex.muscleGroup.toLowerCase()))].slice(0, 3).join(', ');
  const isFirstRun = plan.exercises.every(ex => ex.plannedWeight === 0 && !ex.lastSummary);

  let coachNote: string;
  if (noted?.coachNote) {
    // Lead with the day's most interesting progression call
    const shortName = noted.name.split(' ').slice(0, 3).join(' ');
    coachNote = `${shortName}: ${noted.coachNote}`;
  } else if (isFirstRun) {
    coachNote = rotate([
      `First run of ${plan.sessionName} — today we set your baselines. Pick weights you can control for clean reps.`,
      `New territory: ${plan.sessionName}. Start conservative and find your working weights — the numbers climb fast from here.`,
      `${plan.sessionName}, round one. Leave a couple reps in the tank today; I'll take it from there.`,
    ]);
  } else {
    coachNote = rotate([
      `${totalSets} working sets across ${muscles}. Match your last loads and chase the rep targets.`,
      `${muscles} today — ${totalSets} sets. Steal an extra rep anywhere you can; that's how the weight goes up.`,
      `Plan: ${totalSets} sets hitting ${muscles}. Equal last session first, then push where it feels strong.`,
    ]);
  }

  // Weekly context — coaches count your week for you
  if (week?.target) {
    const n = week.done + 1;
    if (n === week.target)     coachNote += ` This one completes your week.`;
    else if (n < week.target)  coachNote += ` Session ${n} of ${week.target} this week.`;
  }

  return {
    sessionName:   plan.sessionName,
    exerciseCount: plan.exercises.length,
    estMinutes:    Math.round(estSec / 60 / 5) * 5,
    cardioMinutes: plan.cardio?.minutes ?? 0,
    cardioLabel:   plan.cardio?.label ?? null,
    // Scoped to lifts in TODAY's session — a gain on an exercise you're about
    // to do lands; a gain on something you trained last week is noise.
    progressNote:  highlightSentence(
      await getProgressHighlight(plan.exercises.map(e => e.variationId)),
    ),
    exerciseNames: plan.exercises.slice(0, 3).map(ex => ex.name),
    coachNote,
    exerciseFacts: plan.exercises.map(ex => ({
      name: ex.name, sets: ex.plannedSets, targetReps: ex.plannedReps,
      weight: ex.plannedWeight, lastSummary: ex.lastSummary, coachNote: ex.coachNote,
    })),
  };
}

function weekStartMs(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  return d.getTime();
}

/** Workout days this week + consecutive-week streak. */
export async function getWeekStats(): Promise<WeekStats> {
  const rows = await db
    .select({ startedAt: sessions.startedAt })
    .from(sessions)
    .where(isNotNull(sessions.completedAt));

  const times = rows.map(r =>
    r.startedAt instanceof Date ? r.startedAt.getTime() : Number(r.startedAt));

  const WEEK = 7 * 86_400_000;
  const thisWeek = weekStartMs(Date.now());

  const dayKeys = new Set<number>();
  const weekKeys = new Set<number>();
  for (const t of times) {
    weekKeys.add(weekStartMs(t));
    if (weekStartMs(t) === thisWeek) dayKeys.add(Math.floor(t / 86_400_000));
  }

  // Streak: current week counts if trained; otherwise start from last week
  // (an in-progress week shouldn't break the streak).
  let streak = 0;
  let cursor = weekKeys.has(thisWeek) ? thisWeek : thisWeek - WEEK;
  while (weekKeys.has(cursor)) {
    streak++;
    cursor -= WEEK;
  }

  return { doneThisWeek: dayKeys.size, streakWeeks: streak };
}
