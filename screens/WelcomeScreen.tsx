import React, { useEffect, useRef } from 'react';
import {
  View, Text, Image, TouchableOpacity, StyleSheet, SafeAreaView, Animated, Easing,
} from 'react-native';
import type { UiPalette } from '../theme';
import { usePalette, useThemedStyles } from '../useTheme';

/**
 * Two jobs, one screen.
 *
 * `returning: false` — the first thing a new user sees. Introduces the coach
 * before asking eleven questions, so intake reads as a conversation, not a form.
 *
 * `returning: true` — the cold-launch greeting for an existing user. Shown every
 * time the app starts fresh (not on resume from background, which never
 * remounts). It auto-advances after a beat, and a tap anywhere skips it, so it
 * reads as an opening rather than a gate.
 *
 * The flame breathes (a slow scale/opacity loop) and the copy staggers in —
 * motion is used once, at the moment it earns attention.
 */

interface Props {
  onStart: () => void;
  returning?: boolean;
}

const HOLD_MS = 1900;

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning.';
  if (h < 18) return 'Good afternoon.';
  return 'Good evening.';
}

export default function WelcomeScreen({ onStart, returning = false }: Props) {
  const C = usePalette();
  const s = useThemedStyles(makeStyles);

  // Auto-advance the returning-user greeting. Guarded so a tap that fires
  // first can't get double-dismissed by the timer landing afterwards.
  const done = useRef(false);
  const finish = () => { if (!done.current) { done.current = true; onStart(); } };

  useEffect(() => {
    if (!returning) return;
    const t = setTimeout(finish, HOLD_MS);
    return () => clearTimeout(t);
  }, [returning]);

  const flame = useRef(new Animated.Value(0)).current;   // entry
  const breathe = useRef(new Animated.Value(0)).current; // idle loop
  const copy = useRef(new Animated.Value(0)).current;
  const cta = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.timing(flame, { toValue: 1, duration: 620, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(copy,  { toValue: 1, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(cta,   { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, []);

  const flameStyle = {
    opacity: flame,
    transform: [
      { translateY: flame.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) },
      { scale: Animated.multiply(
          flame.interpolate({ inputRange: [0, 1], outputRange: [0.84, 1] }),
          breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] }),
        ) },
    ],
  };
  const rise = (v: Animated.Value) => ({
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  });

  // Returning user: greeting only, tap anywhere to skip the wait.
  if (returning) {
    return (
      <TouchableOpacity style={s.root} activeOpacity={1} onPress={finish}>
        <SafeAreaView style={s.root}>
          <View style={s.body}>
            <Animated.View style={flameStyle}>
              <Image source={require('../assets/splash-icon.png')} style={s.flame} resizeMode="contain" />
            </Animated.View>

            <Animated.View style={[s.copyBlock, rise(copy)]}>
              <Text style={s.wordmark}>PROMETHEUS</Text>
              <Text style={s.headline}>{greeting()}</Text>
              <Text style={s.body1}>Your coach picked up where you left off.</Text>
            </Animated.View>
          </View>

          <Animated.View style={[s.footer, rise(cta)]}>
            <Text style={s.footnote}>Tap to continue</Text>
          </Animated.View>
        </SafeAreaView>
      </TouchableOpacity>
    );
  }

  return (
    <SafeAreaView style={s.root}>
      <View style={s.body}>
        <Animated.View style={flameStyle}>
          <Image source={require('../assets/splash-icon.png')} style={s.flame} resizeMode="contain" />
        </Animated.View>

        <Animated.View style={[s.copyBlock, rise(copy)]}>
          <Text style={s.wordmark}>PROMETHEUS</Text>
          <Text style={s.headline}>Your coach{'\n'}learns you.</Text>
          <Text style={s.body1}>
            Every session is built from what you actually lifted. Rate how hard it felt, note how it
            went, and the next workout adjusts. Weights, reps, deloads, and rest all move with you.
          </Text>
        </Animated.View>
      </View>

      <Animated.View style={[s.footer, rise(cta)]}>
        <TouchableOpacity style={s.cta} onPress={finish} activeOpacity={0.85}>
          <Text style={s.ctaText}>Build my program</Text>
        </TouchableOpacity>
        <Text style={s.footnote}>Takes about two minutes. No account needed.</Text>
      </Animated.View>
    </SafeAreaView>
  );
}

const makeStyles = (C: UiPalette) => StyleSheet.create({
  root:  { flex: 1, backgroundColor: C.BG },
  body:  { flex: 1, justifyContent: 'center', paddingHorizontal: 28 },
  flame: { width: 108, height: 108, marginBottom: 30 },

  copyBlock: {},
  wordmark: {
    color: C.GREEN, fontSize: 12, fontFamily: 'Archivo_800ExtraBold',
    letterSpacing: 3.2, marginBottom: 14,
  },
  headline: {
    color: C.TEXT, fontSize: 34, lineHeight: 38, fontFamily: 'Archivo_800ExtraBold',
    letterSpacing: -0.85, marginBottom: 16,
  },
  body1: { color: C.DIM2, fontSize: 15, lineHeight: 23 },

  footer: { paddingHorizontal: 28, paddingBottom: 24 },
  cta: {
    backgroundColor: C.GREEN, borderRadius: 8, height: 58,
    alignItems: 'center', justifyContent: 'center',
  },
  ctaText: { color: C.ON_ACCENT, fontSize: 17, fontFamily: 'Archivo_800ExtraBold' },
  footnote: { color: C.DIM, fontSize: 12, textAlign: 'center', marginTop: 14 },
});
