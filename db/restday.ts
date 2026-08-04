/**
 * Rest-day awareness.
 *
 * The user picks their training days at intake, and until now nothing read that
 * back — the home screen presented the next session every day, so opening the
 * app on a scheduled rest day told you to train. That is the coach contradicting
 * its own plan.
 *
 * Rest days are a suggestion like everything else: the session is still one tap
 * away for anyone who wants to train anyway.
 */

export function trainingDaySet(trainingDays: string | null | undefined): Set<number> {
  return new Set(
    (trainingDays ?? '')
      .split(',')
      .map(s => parseInt(s.trim(), 10))
      .filter(n => Number.isInteger(n) && n >= 0 && n <= 6),
  );
}

/** True when today is deliberately NOT a training day. */
export function isRestDay(trainingDays: string | null | undefined, now = new Date()): boolean {
  const days = trainingDaySet(trainingDays);
  if (days.size === 0) return false;   // never chose specific days → every day is fair game
  return !days.has(now.getDay());
}

/** Days until the next scheduled training day (1 = tomorrow). 0 if none set. */
export function daysUntilNextTrainingDay(trainingDays: string | null | undefined, now = new Date()): number {
  const days = trainingDaySet(trainingDays);
  if (days.size === 0) return 0;
  for (let i = 1; i <= 7; i++) {
    if (days.has((now.getDay() + i) % 7)) return i;
  }
  return 0;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * A short recovery note. Rotates by day so it doesn't read like one canned
 * line, and stays factual rather than motivational-poster.
 */
export function restDayNote(trainingDays: string | null | undefined, now = new Date()): string {
  const until = daysUntilNextTrainingDay(trainingDays, now);
  const next = until > 0 ? DAY_NAMES[(now.getDay() + until) % 7] : null;
  const when = until === 1 ? 'Back at it tomorrow' : next ? `Back at it ${next}` : 'Back at it soon';

  const notes = [
    `${when}. Muscle is built while you recover, not while you lift.`,
    `${when}. Eat enough, sleep enough — that's the work today.`,
    `${when}. A walk or some easy movement is fine; it won't cost you anything.`,
    `${when}. Rest days are part of the program, not a gap in it.`,
  ];
  return notes[Math.floor(now.getTime() / 86_400_000) % notes.length];
}
