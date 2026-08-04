/**
 * Theme hooks — palette + StyleSheet for the active color scheme.
 *
 * The scheme is the user's choice ('light' | 'dark') or 'system', which
 * follows the device. The preference is persisted, so it survives restarts.
 *
 * Usage in a screen:
 *   const C = usePalette();
 *   const s = useThemedStyles(makeStyles);
 * where `makeStyles` is a module-level `(C: UiPalette) => StyleSheet.create({…})`.
 */

import React, { createContext, useContext, useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { UI_DARK, UI_LIGHT, type Scheme, type UiPalette } from './theme';

export type ThemePref = 'system' | 'light' | 'dark';

const PREF_KEY = 'prometheus_theme_pref';

interface Ctx { pref: ThemePref; setPref: (p: ThemePref) => void }
const ThemeCtx = createContext<Ctx>({ pref: 'system', setPref: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>('system');

  useEffect(() => {
    SecureStore.getItemAsync(PREF_KEY)
      .then(v => { if (v === 'light' || v === 'dark' || v === 'system') setPrefState(v); })
      .catch(() => {});
  }, []);

  const setPref = (p: ThemePref) => {
    setPrefState(p);
    SecureStore.setItemAsync(PREF_KEY, p).catch(() => {});
  };

  return React.createElement(ThemeCtx.Provider, { value: { pref, setPref } }, children);
}

export function useThemePref(): Ctx {
  return useContext(ThemeCtx);
}

export function useScheme(): Scheme {
  const device = useColorScheme();
  const { pref } = useContext(ThemeCtx);
  if (pref === 'light') return 'light';
  if (pref === 'dark')  return 'dark';
  return device === 'light' ? 'light' : 'dark';
}

export function usePalette(): UiPalette {
  return useScheme() === 'light' ? UI_LIGHT : UI_DARK;
}

const cache = new WeakMap<object, Partial<Record<Scheme, unknown>>>();

export function useThemedStyles<T>(factory: (c: UiPalette) => T): T {
  const scheme = useScheme();
  let bucket = cache.get(factory as object);
  if (!bucket) { bucket = {}; cache.set(factory as object, bucket); }
  if (!bucket[scheme]) {
    bucket[scheme] = factory(scheme === 'light' ? UI_LIGHT : UI_DARK);
  }
  return bucket[scheme] as T;
}
