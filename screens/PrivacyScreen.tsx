import React from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, SafeAreaView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { UiPalette } from '../theme';
import { usePalette, useThemedStyles } from '../useTheme';

/**
 * Privacy + safety. Plain language, no legalese — the point is that a user
 * can answer "where does my data go?" in ten seconds.
 */

interface Props { onBack: () => void; hasAiKey: boolean }

export default function PrivacyScreen({ onBack, hasAiKey }: Props) {
  const C = usePalette();
  const s = useThemedStyles(makeStyles);

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} hitSlop={HIT} style={s.headerBtn}>
          <Text style={s.backText}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle}>PRIVACY & SAFETY</Text>
        <View style={s.headerBtn} />
      </View>

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>

        <Row
          C={C} s={s}
          icon="phone-portrait-outline"
          title="Your training data stays on this phone"
          body="Workouts, weights, notes, and progress are stored in a database on your device. There are no accounts, no sign-in, and no server holding your information. We can't see your data because we never receive it."
        />

        <Row
          C={C} s={s}
          icon="eye-off-outline"
          title="No tracking, no ads, no selling"
          body="Prometheus has no analytics, no advertising, and no third-party trackers. Nothing about how you use the app is collected or shared."
        />

        <Row
          C={C} s={s}
          icon="sparkles-outline"
          title={hasAiKey ? 'AI coach voice is ON' : 'AI coach voice is optional'}
          body={
            hasAiKey
              ? "You've added an API key, so your daily brief and coach chat are written by Claude. When that happens, a summary of your workout — exercise names, weights, reps, difficulty ratings, and any notes you wrote, which may mention injuries — is sent to Anthropic's API to generate the reply. It is not used to train models. Turn this off any time from the coach menu and the app goes back to fully offline."
              : "The AI voice is off. Your coach runs entirely on this phone. If you turn it on by adding an API key, a summary of your workout — including any notes you write, which may mention injuries — would be sent to Anthropic's API to write your brief. Nothing is sent while it's off."
          }
        />

        <Row
          C={C} s={s}
          icon="download-outline"
          title="Back up your history"
          body="Because your data lives only here, deleting the app deletes your training log permanently. Export a CSV backup any time from the Progress screen. Do it occasionally — especially before changing phones."
        />

        <View style={s.divider} />

        <Row
          C={C} s={s}
          icon="fitness-outline"
          tone="caution"
          title="This is coaching, not medical advice"
          body="Prometheus builds strength programs from established training principles, but it is not a doctor, physical therapist, or licensed trainer, and it cannot see your form. Talk to a healthcare professional before starting a new program, especially if you have an injury, a medical condition, or you're returning from a long break."
        />

        <Row
          C={C} s={s}
          icon="warning-outline"
          tone="caution"
          title="Stop if something hurts"
          body="Sharp pain is not something to train through. Stop the exercise, use the swap button to pick another, and note what happened — the coach will hold the load on that movement. If pain persists, see a professional. You are always in charge: every weight and rep the coach suggests can be changed."
        />

        <Text style={s.footer}>
          You control your data. You control your training. The coach makes suggestions from what you log.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ C, s, icon, title, body, tone }: {
  C: UiPalette; s: any; icon: any; title: string; body: string; tone?: 'caution';
}) {
  return (
    <View style={s.row}>
      <View style={[s.iconWrap, tone === 'caution' && { backgroundColor: C.CAUTION_BG }]}>
        <Ionicons name={icon} size={20} color={tone === 'caution' ? C.CAUTION : C.GREEN} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle}>{title}</Text>
        <Text style={s.rowBody}>{body}</Text>
      </View>
    </View>
  );
}

const HIT = { top: 12, bottom: 12, left: 12, right: 12 };

const makeStyles = (C: UiPalette) => StyleSheet.create({
  root:    { flex: 1, backgroundColor: C.BG },
  header:  { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  headerBtn:   { minWidth: 60 },
  backText:    { color: C.GREEN, fontSize: 16 },
  headerTitle: { flex: 1, textAlign: 'center', color: C.TEXT, fontSize: 13, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.9 },

  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 48 },

  row:      { flexDirection: 'row', gap: 14, marginBottom: 26 },
  iconWrap: { width: 38, height: 38, borderRadius: 8, backgroundColor: C.GREEN_BG, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { color: C.TEXT, fontSize: 16, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginBottom: 6 },
  rowBody:  { color: C.DIM2, fontSize: 14, lineHeight: 21 },

  divider:  { height: 1, backgroundColor: C.BORDER, marginBottom: 26 },

  footer:   { color: C.DIM, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 4 },
});
