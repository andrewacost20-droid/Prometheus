/**
 * CSV export — the user's escape hatch. Every logged set, one row each,
 * written to a file and handed to the OS share sheet (Files, Mail, Drive…).
 *
 * Local-first apps must be exportable: deleting the app or switching phones
 * should never mean losing years of training history.
 */

import { db } from './client';
import { sessions, exercisesInSession, sets, variations } from './schema';
import { eq, isNotNull } from 'drizzle-orm';

/** RFC-4180 escaping: wrap in quotes, double any inner quotes. */
function cell(v: string | number | null | undefined): string {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function isoDate(t: Date | number): string {
  const d = t instanceof Date ? t : new Date(Number(t));
  return d.toISOString().slice(0, 10);
}

function isoTime(t: Date | number): string {
  const d = t instanceof Date ? t : new Date(Number(t));
  return d.toISOString().slice(11, 16);
}

/** Builds the full workout history as CSV text (one row per completed set). */
export async function buildHistoryCsv(): Promise<{ csv: string; rows: number }> {
  const rows = await db
    .select({
      sessionId:   sessions.id,
      sessionName: sessions.name,
      startedAt:   sessions.startedAt,
      completedAt: sessions.completedAt,
      exerciseId:  exercisesInSession.id,
      exOrder:     exercisesInSession.orderIndex,
      variation:   variations.name,
      equipment:   variations.equipment,
      rating:      exercisesInSession.difficultyRating,
      note:        exercisesInSession.note,
      setOrder:    sets.orderIndex,
      weight:      sets.actualWeight,
      reps:        sets.actualReps,
    })
    .from(sets)
    .innerJoin(exercisesInSession, eq(sets.exerciseInSessionId, exercisesInSession.id))
    .innerJoin(sessions, eq(exercisesInSession.sessionId, sessions.id))
    .innerJoin(variations, eq(exercisesInSession.variationId, variations.id))
    .where(isNotNull(sessions.completedAt));

  const done = rows.filter(r => r.weight != null && r.reps != null);

  done.sort((a, b) => {
    const ta = a.startedAt instanceof Date ? a.startedAt.getTime() : Number(a.startedAt);
    const tb = b.startedAt instanceof Date ? b.startedAt.getTime() : Number(b.startedAt);
    return ta - tb || a.exOrder - b.exOrder || a.setOrder - b.setOrder;
  });

  const header = [
    'date', 'time', 'session', 'exercise', 'equipment',
    'set', 'weight_lbs', 'reps', 'volume_lbs', 'difficulty_1_5', 'note',
  ].join(',');

  const lines = done.map(r => [
    cell(isoDate(r.startedAt)),
    cell(isoTime(r.startedAt)),
    cell(r.sessionName),
    cell(r.variation),
    cell(r.equipment ?? ''),
    cell(r.setOrder + 1),
    cell(r.weight),
    cell(r.reps),
    cell(Math.round((r.weight ?? 0) * (r.reps ?? 0))),
    cell(r.rating ?? ''),
    cell(r.note ?? ''),
  ].join(','));

  return { csv: [header, ...lines].join('\n'), rows: lines.length };
}
