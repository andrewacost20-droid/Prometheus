import React, { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, SafeAreaView, ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getExerciseHistory, type ExerciseHistory } from '../db/exerciseHistory';
import { toDisplay, unitLabel, fmtWeight, type Units } from '../units';
import type { UiPalette } from '../theme';
import { usePalette, useThemedStyles } from '../useTheme';

/**
 * Everything the user has ever done with one exercise.
 *
 * The app previously had no per-exercise view at all — weekly volume and a
 * top-6 trend list were the only history surfaces, so "what did I bench two
 * months ago?" was unanswerable. Every competing app answers it in one tap.
 *
 * Reads only permanent tables, so history survives program regeneration,
 * deloads, and swaps.
 */

const MONTH = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const fmtDate = (d: Date) => `${MONTH[d.getMonth()]} ${d.getDate()}`;

interface Props {
  variationId: string;
  units: Units;
  onBack: () => void;
}

export default function ExerciseDetailScreen({ variationId, units: U, onBack }: Props) {
  const C = usePalette();
  const s = useThemedStyles(makeStyles);
  const [hist, setHist]       = useState<ExerciseHistory | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try { setHist(await getExerciseHistory(variationId)); }
      finally { setLoading(false); }
    })();
  }, [variationId]);

  // Chart bounds. A flat line still needs a non-zero range or every bar renders
  // at full height and the chart lies about progress.
  const trend = (hist?.sessions ?? []).slice(0, 12).reverse();
  const e1rms = trend.map(t => t.e1rm).filter(v => v > 0);
  const maxE  = e1rms.length ? Math.max(...e1rms) : 0;
  const minE  = e1rms.length ? Math.min(...e1rms) : 0;
  const span  = Math.max(1, maxE - minE);

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} style={s.headerBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Ionicons name="chevron-back" size={22} color={C.GREEN} />
          <Text style={s.backText}>Back</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.GREEN} /></View>
      ) : !hist ? (
        <View style={s.center}><Text style={s.emptyBody}>That exercise could not be found.</Text></View>
      ) : (
        <ScrollView contentContainerStyle={s.scrollContent} showsVerticalScrollIndicator={false}>
          <Text style={s.title}>{hist.name}</Text>
          <Text style={s.subtitle}>
            {hist.muscle.toUpperCase()}
            {hist.equipment ? ` · ${hist.equipment}` : ''}
          </Text>

          {hist.sessions.length === 0 ? (
            <View style={s.card}>
              <Text style={s.emptyBody}>
                You haven't logged this one yet. Once you do, every session shows up here.
              </Text>
            </View>
          ) : (
            <>
              {/* ── Personal best ── */}
              <View style={s.card}>
                <Text style={s.cardTitle}>PERSONAL BEST</Text>
                <Text style={s.prValue}>
                  {hist.bestSet
                    ? `${fmtWeight(hist.bestSet.weight, U)} × ${hist.bestSet.reps}`
                    : '—'}
                </Text>
                <Text style={s.prMeta}>
                  {hist.bestSetDate ? `${fmtDate(hist.bestSetDate)} · ` : ''}
                  est. 1RM {Math.round(toDisplay(hist.bestE1rm, U))} {unitLabel(U)}
                </Text>
                <View style={s.statRow}>
                  <Stat s={s} label="SESSIONS" value={String(hist.sessions.length)} />
                  <View style={s.statDiv} />
                  <Stat s={s} label="TOTAL SETS" value={String(hist.totalSets)} />
                  <View style={s.statDiv} />
                  <Stat s={s} label="SINCE" value={hist.firstDate ? fmtDate(hist.firstDate) : '—'} />
                </View>
              </View>

              {/* ── Estimated 1RM trend ── */}
              {trend.length > 1 && (
                <View style={s.card}>
                  <Text style={s.cardTitle}>ESTIMATED 1RM</Text>
                  <Text style={s.cardSub}>Last {trend.length} sessions, oldest to newest</Text>
                  <View style={s.chart}>
                    {trend.map((t, i) => {
                      const h = t.e1rm > 0 ? 12 + ((t.e1rm - minE) / span) * 76 : 3;
                      const isBest = t.e1rm === maxE && maxE > 0;
                      return (
                        <View key={i} style={s.chartCol}>
                          <View style={[s.chartBar, { height: h }, isBest && s.chartBarBest]} />
                          <Text style={s.chartLabel}>{fmtDate(t.date)}</Text>
                        </View>
                      );
                    })}
                  </View>
                  <View style={s.chartAxis}>
                    <Text style={s.chartAxisText}>{Math.round(toDisplay(minE, U))}</Text>
                    <Text style={s.chartAxisText}>{Math.round(toDisplay(maxE, U))} {unitLabel(U)}</Text>
                  </View>
                </View>
              )}

              {/* ── Every session ── */}
              <View style={s.card}>
                <Text style={s.cardTitle}>EVERY SESSION</Text>
                {hist.sessions.map(ses => (
                  <View key={ses.sessionId} style={s.sesRow}>
                    <View style={s.sesHead}>
                      <Text style={s.sesDate}>{fmtDate(ses.date)}</Text>
                      <Text style={s.sesVolume}>
                        {Math.round(toDisplay(ses.volume, U)).toLocaleString()} {unitLabel(U)}
                      </Text>
                    </View>
                    <Text style={s.sesSets}>
                      {ses.sets.map(st => `${fmtWeight(st.weight, U)}×${st.reps}`).join('   ')}
                    </Text>
                    {ses.note ? <Text style={s.sesNote}>"{ses.note}"</Text> : null}
                  </View>
                ))}
              </View>
            </>
          )}
          <View style={{ height: 40 }} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Stat({ s, label, value }: { s: any; label: string; value: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={s.statValue}>{value}</Text>
    </View>
  );
}

const makeStyles = (C: UiPalette) => StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.BG },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 },
  headerBtn: { flexDirection: 'row', alignItems: 'center' },
  backText: { color: C.GREEN, fontSize: 16, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },

  scrollContent: { paddingHorizontal: 20, paddingTop: 8 },
  title:    { color: C.TEXT, fontSize: 26, lineHeight: 30, fontFamily: 'Archivo_800ExtraBold', letterSpacing: -0.6 },
  subtitle: { color: C.DIM, fontSize: 11, letterSpacing: 1.3, marginTop: 6, marginBottom: 20, fontFamily: 'Archivo_800ExtraBold' },

  card: {
    backgroundColor: C.SURF, borderRadius: 14, borderWidth: 1, borderColor: C.BORDER,
    padding: 18, marginBottom: 14,
  },
  cardTitle: { color: C.DIM, fontSize: 11, letterSpacing: 1.4, fontFamily: 'Archivo_800ExtraBold' },
  cardSub:   { color: C.DIM2, fontSize: 12, marginTop: 4 },

  prValue: { color: C.TEXT, fontSize: 30, fontFamily: 'Archivo_800ExtraBold', letterSpacing: -0.8, marginTop: 10 },
  prMeta:  { color: C.DIM2, fontSize: 13, marginTop: 4 },

  statRow:   { flexDirection: 'row', alignItems: 'center', marginTop: 18, paddingTop: 16, borderTopWidth: 1, borderTopColor: C.BORDER },
  stat:      { flex: 1, alignItems: 'center' },
  statDiv:   { width: 1, height: 26, backgroundColor: C.BORDER },
  statLabel: { color: C.DIM, fontSize: 9, letterSpacing: 1.1, fontFamily: 'Archivo_800ExtraBold' },
  statValue: { color: C.TEXT, fontSize: 15, marginTop: 4, fontFamily: 'Archivo_800ExtraBold' },

  chart:      { flexDirection: 'row', alignItems: 'flex-end', height: 108, marginTop: 16, gap: 4 },
  chartCol:   { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  chartBar:   { width: '100%', backgroundColor: C.GREEN_BD, borderRadius: 3 },
  chartBarBest: { backgroundColor: C.GREEN },
  chartLabel: { color: C.DIM, fontSize: 8, marginTop: 5 },
  chartAxis:  { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  chartAxisText: { color: C.DIM, fontSize: 10 },

  sesRow:    { paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.BORDER },
  sesHead:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  sesDate:   { color: C.TEXT, fontSize: 14, fontFamily: 'Archivo_800ExtraBold' },
  sesVolume: { color: C.DIM, fontSize: 12 },
  sesSets:   { color: C.DIM2, fontSize: 13, marginTop: 5, fontVariant: ['tabular-nums'] },
  sesNote:   { color: C.DIM, fontSize: 12, marginTop: 5, fontStyle: 'italic' },

  emptyBody: { color: C.DIM2, fontSize: 14, lineHeight: 21, textAlign: 'center' },
});
