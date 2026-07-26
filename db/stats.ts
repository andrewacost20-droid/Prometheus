/**
 * Read-only aggregates for the Progress screen.
 *
 * e1RM uses the Epley formula: weight × (1 + reps/30). Reps are capped at 15
 * for the estimate — rep-out sets beyond that produce junk extrapolations.
 */

import { db } from './client';
import { sessions, exercisesInSession, sets, variations } from './schema';
import { eq, isNotNull } from 'drizzle-orm';

export interface WeekVolume {
  weekStart: Date;   // Sunday
  volume: number;    // total lbs lifted
  workouts: number;
}

export interface LiftTrend {
  variationId: string;
  name: string;
  currentE1RM: number;
  prevE1RM: number | null;  // ~4 weeks earlier (closest earlier session)
  sessionsLogged: number;
}

function epley(weight: number, reps: number): number {
  return weight * (1 + Math.min(reps, 15) / 30);
}

function weekStartOf(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - x.getDay());
  return x;
}

interface FlatSet {
  startedAt: number;
  variationId: string;
  name: string;
  weight: number;
  reps: number;
}

async function loadDoneSets(): Promise<FlatSet[]> {
  const rows = await db
    .select({
      startedAt:   sessions.startedAt,
      completedAt: sessions.completedAt,
      variationId: exercisesInSession.variationId,
      name:        variations.name,
      weight:      sets.actualWeight,
      reps:        sets.actualReps,
    })
    .from(sets)
    .innerJoin(exercisesInSession, eq(sets.exerciseInSessionId, exercisesInSession.id))
    .innerJoin(sessions, eq(exercisesInSession.sessionId, sessions.id))
    .innerJoin(variations, eq(exercisesInSession.variationId, variations.id))
    .where(isNotNull(sessions.completedAt));

  return rows
    .filter(r => r.weight != null && r.reps != null)
    .map(r => ({
      startedAt:   r.startedAt instanceof Date ? r.startedAt.getTime() : Number(r.startedAt),
      variationId: r.variationId,
      name:        r.name,
      weight:      r.weight!,
      reps:        r.reps!,
    }));
}

/** Total volume per week for the last `weeks` weeks (oldest first). */
export async function getWeeklyVolume(weeks = 8): Promise<WeekVolume[]> {
  const flat = await loadDoneSets();
  const now = new Date();
  const out: WeekVolume[] = [];

  for (let i = weeks - 1; i >= 0; i--) {
    const start = weekStartOf(new Date(now.getTime() - i * 7 * 86_400_000));
    const end = start.getTime() + 7 * 86_400_000;
    const inWeek = flat.filter(f => f.startedAt >= start.getTime() && f.startedAt < end);
    const workoutDays = new Set(inWeek.map(f => Math.floor(f.startedAt / 86_400_000)));
    out.push({
      weekStart: start,
      volume:    Math.round(inWeek.reduce((sum, f) => sum + f.weight * f.reps, 0)),
      workouts:  workoutDays.size,
    });
  }
  return out;
}

/** All-time best e1RM for one variation (0 = no loaded history). */
export async function getBestE1RM(variationId: string): Promise<number> {
  const rows = await db
    .select({
      weight: sets.actualWeight,
      reps:   sets.actualReps,
    })
    .from(sets)
    .innerJoin(exercisesInSession, eq(sets.exerciseInSessionId, exercisesInSession.id))
    .innerJoin(sessions, eq(exercisesInSession.sessionId, sessions.id))
    .where(eq(exercisesInSession.variationId, variationId));

  let best = 0;
  for (const r of rows) {
    if (r.weight != null && r.weight > 0 && r.reps != null) {
      best = Math.max(best, epley(r.weight, r.reps));
    }
  }
  return best;
}

/**
 * The user's most-trained lifts with current vs ~4-weeks-ago estimated 1RM.
 * Bodyweight (0-lb) sets are excluded — Epley needs load.
 */
export async function getTopLiftTrends(limit = 6): Promise<LiftTrend[]> {
  const flat = (await loadDoneSets()).filter(f => f.weight > 0);

  // Best e1RM per variation per session-day
  const byVariation = new Map<string, { name: string; days: Map<number, number> }>();
  for (const f of flat) {
    const entry = byVariation.get(f.variationId) ?? { name: f.name, days: new Map() };
    const day = Math.floor(f.startedAt / 86_400_000);
    entry.days.set(day, Math.max(entry.days.get(day) ?? 0, epley(f.weight, f.reps)));
    byVariation.set(f.variationId, entry);
  }

  const trends: LiftTrend[] = [];
  for (const [variationId, { name, days }] of byVariation) {
    if (days.size < 2) continue;
    const sorted = [...days.entries()].sort((a, b) => a[0] - b[0]);
    const [lastDay, currentE1RM] = sorted[sorted.length - 1];

    // closest session at least 21 days before the latest; fall back to earliest
    const target = lastDay - 28;
    let prev: number | null = null;
    for (let i = sorted.length - 2; i >= 0; i--) {
      prev = sorted[i][1];
      if (sorted[i][0] <= lastDay - 21) break;
    }

    trends.push({
      variationId,
      name,
      currentE1RM: Math.round(currentE1RM),
      prevE1RM:    prev != null ? Math.round(prev) : null,
      sessionsLogged: days.size,
    });
  }

  return trends
    .sort((a, b) => b.sessionsLogged - a.sessionsLogged || b.currentE1RM - a.currentE1RM)
    .slice(0, limit);
}
