/**
 * LLM coach voice — turns the progression engine's decisions into a daily
 * brief that reads like a human coach wrote it.
 *
 * Design rules:
 *   - The LLM writes WORDS only. All decisions (weights, reps, deloads) come
 *     from the local engine and are passed in as facts it must not change.
 *   - Template fallback on any failure (no key, offline, timeout, API error).
 *   - One generation per day per session, cached — reopening the home screen
 *     costs nothing.
 *   - Key lives in the device keychain (expo-secure-store), never in the DB.
 *     DEV-ONLY approach: a public release must proxy through a server instead
 *     of shipping direct API access.
 */

import * as SecureStore from 'expo-secure-store';

const KEY_NAME   = 'prometheus_llm_key';
const CACHE_NAME = 'prometheus_brief_cache';
const MODEL      = 'claude-haiku-4-5';
const TIMEOUT_MS = 8000;

// ── Key management ──────────────────────────────────────────────────────────

export async function getLlmKey(): Promise<string | null> {
  try { return await SecureStore.getItemAsync(KEY_NAME); } catch { return null; }
}

export async function setLlmKey(key: string): Promise<void> {
  if (key.trim().length === 0) {
    await SecureStore.deleteItemAsync(KEY_NAME);
  } else {
    await SecureStore.setItemAsync(KEY_NAME, key.trim());
  }
  await SecureStore.deleteItemAsync(CACHE_NAME).catch(() => {});
}

// ── Brief generation ────────────────────────────────────────────────────────

export interface BriefContext {
  sessionName:  string;
  goal:         string;
  experience:   string;
  age?:         number | null;
  sex?:         string | null;
  bodyweight?:  number | null;
  doneThisWeek: number;
  targetDays:   number | null;
  streakWeeks:  number;
  exercises: Array<{
    name:        string;
    sets:        number;
    targetReps:  number;
    weight:      number;         // 0 = bodyweight / not set yet
    lastSummary: string | null;  // "135 lbs × 8, 8, 7 · Hard"
    coachNote:   string | null;  // the engine's reasoning for today
  }>;
}

const SYSTEM = `You are Prometheus, an experienced strength coach — warm, direct, encouraging but never fake. Write the athlete's daily pre-workout brief.

Rules:
- 2-3 sentences, max ~55 words. Plain text, no emojis, no markdown, no greeting.
- Use ONLY the facts provided. Never invent numbers, exercises, or history.
- The plan is already decided — explain or motivate it, never change it.
- If an exercise has a note about pain or holding load, acknowledge it with care.
- Reference something specific from their recent performance when available.
- No medical advice.`;

// ── Weekly recap ────────────────────────────────────────────────────────────

const RECAP_SYSTEM = `You are Prometheus, the user's strength coach. They JUST finished the final workout of their training week. Write their week-in-review.

Rules:
- 3-5 sentences, max ~80 words. Plain text, no emojis, no markdown, no greeting.
- Use ONLY the numbers provided. Never invent lifts or stats.
- Celebrate what genuinely improved, name the standout lift, be honest about what stalled.
- End with one concrete focus for next week.
- Warm and direct, like a coach who watched every session. No fluff.`;

/** LLM-written weekly recap; falls back to the template on any failure. */
export async function generateWeeklyRecap(ctx: object, fallback: string): Promise<string> {
  const key = await getLlmKey();
  if (!key) return fallback;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type':      'application/json',
        'x-api-key':         key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 220,
        system: RECAP_SYSTEM,
        messages: [{ role: 'user', content: `This week's data:\n${JSON.stringify(ctx, null, 1)}\n\nWrite the weekly recap.` }],
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return fallback;
    const data = await res.json();
    return data?.content?.[0]?.text?.trim() || fallback;
  } catch {
    return fallback;
  }
}

// ── Mid-workout chat ────────────────────────────────────────────────────────

export interface ChatMsg { role: 'user' | 'assistant'; text: string }

const CHAT_SYSTEM = `You are Prometheus, the user's strength coach, talking to them MID-WORKOUT between sets. Style:
- 1-4 sentences. They are in a gym, phone in hand, rest timer running. Be fast and concrete.
- Use ONLY the workout context provided. Never invent their numbers or history.
- You may advise (form cues, rest, effort, whether to push or back off, swap ideas via the app's swap button) but the plan itself is set by the app.
- Pain or injury mentions: tell them to stop that movement now, suggest using the swap button, and see a professional if it persists. No diagnoses, no medical advice.
- Warm, direct, zero fluff. No emojis, no markdown.`;

/**
 * Multi-turn chat with the coach. Returns the reply, or null when no key is
 * set or the request fails (caller shows an honest offline message).
 */
export async function chatWithCoach(history: ChatMsg[], context: object): Promise<string | null> {
  const key = await getLlmKey();
  if (!key) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type':      'application/json',
        'x-api-key':         key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 300,
        system: `${CHAT_SYSTEM}\n\nCurrent workout context:\n${JSON.stringify(context, null, 1)}`,
        messages: history.map(m => ({ role: m.role, content: m.text })),
      }),
    });
    clearTimeout(timer);

    if (!res.ok) return null;
    const data = await res.json();
    return data?.content?.[0]?.text?.trim() ?? null;
  } catch {
    return null;
  }
}

/**
 * Returns the LLM-written brief, or `fallback` (the template line) when no
 * key is set or anything fails. Cached per day+session.
 */
export async function generateDailyBrief(ctx: BriefContext, fallback: string): Promise<string> {
  const key = await getLlmKey();
  if (!key) return fallback;

  const today = new Date().toDateString();
  const cacheId = `${today}|${ctx.sessionName}`;

  try {
    const cached = await SecureStore.getItemAsync(CACHE_NAME);
    if (cached) {
      const { id, text } = JSON.parse(cached);
      if (id === cacheId && text) return text;
    }
  } catch { /* cache miss */ }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type':      'application/json',
        'x-api-key':         key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 160,
        system: SYSTEM,
        messages: [{
          role: 'user',
          content: `Today's session data:\n${JSON.stringify(ctx, null, 1)}\n\nWrite today's brief.`,
        }],
      }),
    });
    clearTimeout(timer);

    if (!res.ok) return fallback;
    const data = await res.json();
    const text: string | undefined = data?.content?.[0]?.text?.trim();
    if (!text || text.length < 10) return fallback;

    await SecureStore.setItemAsync(CACHE_NAME, JSON.stringify({ id: cacheId, text: text.slice(0, 400) }))
      .catch(() => {});
    return text;
  } catch {
    return fallback; // offline / timeout / bad key — voice degrades, decisions don't
  }
}
