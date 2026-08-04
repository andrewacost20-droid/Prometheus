/**
 * Local notifications — rest-timer alerts and training-day reminders.
 *
 * Everything here degrades safely: Expo Go dropped local-notification support,
 * so in development these calls no-op instead of crashing. In a real build
 * (TestFlight / App Store) they work normally.
 *
 * Nothing is scheduled unless the user opted in.
 */

import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const PREF_KEY = 'prometheus_notify';
const REMINDER_TAG = 'training-reminder';

let handlerSet = false;
function ensureHandler() {
  if (handlerSet) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowList: true,
    }),
  });
}

// ── Preference ──────────────────────────────────────────────────────────────

export async function notificationsEnabled(): Promise<boolean> {
  try { return (await SecureStore.getItemAsync(PREF_KEY)) === 'on'; } catch { return false; }
}

export async function setNotificationsEnabled(on: boolean): Promise<void> {
  try { await SecureStore.setItemAsync(PREF_KEY, on ? 'on' : 'off'); } catch {}
  if (!on) await cancelTrainingReminders();
}

/** Ask the OS. Returns false if denied or unavailable (e.g. Expo Go). */
export async function requestPermission(): Promise<boolean> {
  try {
    ensureHandler();
    // Cast: the permission response type doesn't resolve cleanly through
    // expo-modules-core here, but `granted` is present at runtime.
    const existing = (await Notifications.getPermissionsAsync()) as any;
    if (existing?.granted || existing?.status === 'granted') return true;
    const req = (await Notifications.requestPermissionsAsync()) as any;
    return !!(req?.granted || req?.status === 'granted');
  } catch {
    return false;
  }
}

// ── Rest timer ──────────────────────────────────────────────────────────────

let restId: string | null = null;

/** Fire a notification when the rest period ends (so the phone can be pocketed). */
export async function scheduleRestAlert(seconds: number, exerciseName: string): Promise<void> {
  if (seconds < 5) return;
  if (!(await notificationsEnabled())) return;
  try {
    ensureHandler();
    await cancelRestAlert();
    restId = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Rest is up',
        body: `Next set: ${exerciseName}`,
        sound: true,
        interruptionLevel: 'timeSensitive',
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds,
        repeats: false,
      },
    });
  } catch { /* Expo Go or denied — the in-app timer still works */ }
}

export async function cancelRestAlert(): Promise<void> {
  try {
    if (restId) { await Notifications.cancelScheduledNotificationAsync(restId); restId = null; }
  } catch {}
}

// ── Training-day reminders ──────────────────────────────────────────────────

/**
 * Weekly reminders on the days the user said they train.
 * `trainingDays` is the profile's comma-separated day indices ("1,3,5", 0=Sun).
 */
export async function scheduleTrainingReminders(trainingDays: string, hour = 17): Promise<void> {
  if (!(await notificationsEnabled())) return;
  const days = trainingDays.split(',').map(d => parseInt(d, 10)).filter(d => d >= 0 && d <= 6);
  if (days.length === 0) return;

  try {
    ensureHandler();
    await cancelTrainingReminders();
    for (const d of days) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Training day',
          body: "Your coach has today's session ready.",
          sound: false,
          data: { tag: REMINDER_TAG },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday: d + 1,          // expo: 1 = Sunday
          hour,
          minute: 0,
        },
      });
    }
  } catch { /* unavailable in Expo Go */ }
}

export async function cancelTrainingReminders(): Promise<void> {
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of all) {
      if ((n.content?.data as any)?.tag === REMINDER_TAG) {
        await Notifications.cancelScheduledNotificationAsync(n.identifier);
      }
    }
  } catch {}
}

/** True when local notifications can actually fire (false in Expo Go). */
export function notificationsSupported(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}
