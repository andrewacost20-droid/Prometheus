/**
 * Warm-up on/off preference.
 *
 * Split out from warmup.ts on purpose. warmup.ts is pure arithmetic and is
 * exercised directly by the Node simulation harness; the moment it imported
 * expo-secure-store it dragged in react-native and the harness could no longer
 * load it at all. Keeping the native dependency in its own file means the ramp
 * logic stays testable outside the app, permanently, with no build-time patch
 * to maintain.
 *
 * SecureStore rather than the profile table because this is a device
 * preference: it needs no migration and it survives program regeneration.
 */
import * as SecureStore from 'expo-secure-store';

const WARMUP_KEY = 'prometheus.warmups.enabled';

export async function warmupsEnabled(): Promise<boolean> {
  try {
    const v = await SecureStore.getItemAsync(WARMUP_KEY);
    return v == null ? true : v === '1';   // on by default
  } catch { return true; }
}

export async function setWarmupsEnabled(on: boolean): Promise<void> {
  try { await SecureStore.setItemAsync(WARMUP_KEY, on ? '1' : '0'); } catch { /* non-fatal */ }
}
