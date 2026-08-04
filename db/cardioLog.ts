/**
 * Persistence for cardio. Kept separate from db/cardio.ts so the prescription
 * logic stays pure and testable without a database.
 *
 * Nothing in the progression engine reads this table — cardio is prescribed
 * and recorded, not autoregulated. It exists so the user can see what they
 * actually did and so weekly activity totals are real rather than assumed.
 */
import { db } from './client';
import { cardioLogs } from './schema';
import { eq, gte, desc } from 'drizzle-orm';
import type { CardioPrescription } from './cardio';

function uid(): string {
  return `cardio_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Record a prescribed cardio block. `actualMinutes` null means the user saw
 * the prescription and moved on without logging — worth distinguishing from
 * zero, which would mean they explicitly did none.
 */
export async function logCardio(
  sessionId: string,
  rx: CardioPrescription,
  actualMinutes: number | null,
  note?: string | null,
  source: 'coach' | 'user' = 'coach',
): Promise<void> {
  await db.insert(cardioLogs).values({
    id:                uid(),
    sessionId,
    modalityId:        rx.modalityId,
    label:             rx.label,
    prescribedMinutes: rx.minutes,
    actualMinutes,
    note:              note ?? null,
    source,
    createdAt:         new Date(),
  });
}

/** Total logged cardio minutes since a date — for the weekly activity total. */
export async function cardioMinutesSince(since: Date): Promise<number> {
  const rows = await db
    .select({ actualMinutes: cardioLogs.actualMinutes })
    .from(cardioLogs)
    .where(gte(cardioLogs.createdAt, since));

  return rows.reduce((sum, r) => sum + (r.actualMinutes ?? 0), 0);
}

/** Cardio attached to one session, for history detail. */
export async function cardioForSession(sessionId: string) {
  return db.select().from(cardioLogs).where(eq(cardioLogs.sessionId, sessionId));
}

/** Most-recent-first modality ids — drives variety so the coach rotates. */
export async function recentCardioModalities(limit = 4): Promise<string[]> {
  const rows = await db
    .select({ modalityId: cardioLogs.modalityId })
    .from(cardioLogs)
    .orderBy(desc(cardioLogs.createdAt))
    .limit(limit);
  return rows.map(r => r.modalityId);
}

/**
 * Modalities the user has deliberately swapped TO at least twice — revealed
 * preference, which beats anything they ticked once at intake. One swap could
 * be curiosity; two is a pattern.
 */
export async function favoredCardioModalities(): Promise<Set<string>> {
  const rows = await db
    .select({ modalityId: cardioLogs.modalityId })
    .from(cardioLogs)
    .where(eq(cardioLogs.source, 'user'));

  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.modalityId, (counts.get(r.modalityId) ?? 0) + 1);
  return new Set([...counts.entries()].filter(([, n]) => n >= 2).map(([id]) => id));
}
