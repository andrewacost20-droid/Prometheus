import React, { useState, useEffect } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, ActivityIndicator,
  StyleSheet, SafeAreaView, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getWeeklyVolume, getTopLiftTrends, WeekVolume, LiftTrend } from '../db/stats';
import { buildHistoryCsv } from '../db/export';
import { unitsOf, unitLabel, toDisplay } from '../units';
import type { UserProfile } from '../db/profile';
import type { UiPalette } from '../theme';
import { usePalette, useThemedStyles } from '../useTheme';

const MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

interface Props { onBack: () => void; profile?: UserProfile | null
  onOpenExercise?: (variationId: string) => void;
}

export default function ProgressScreen({ onBack, profile, onOpenExercise }: Props) {
  const U = unitsOf(profile?.units);
  const C = usePalette();
  const s = useThemedStyles(makeStyles);
  const [loading, setLoading] = useState(true);
  const [weeks, setWeeks]     = useState<WeekVolume[]>([]);
  const [lifts, setLifts]     = useState<LiftTrend[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const [w, l] = await Promise.all([getWeeklyVolume(8), getTopLiftTrends(6)]);
        setWeeks(w); setLifts(l);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const [exporting, setExporting] = useState(false);
  const maxVol = Math.max(1, ...weeks.map(w => w.volume));
  const hasAnyData = weeks.some(w => w.volume > 0) || lifts.length > 0;

  // ── Export every logged set as CSV, then hand it to the share sheet ──
  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const { csv, rows } = await buildHistoryCsv();
      if (rows === 0) {
        Alert.alert('Nothing to export', 'Log a workout first and your history will show up here.');
        return;
      }
      const stamp = new Date().toISOString().slice(0, 10);
      const file = new File(Paths.cache, `prometheus-history-${stamp}.csv`);
      if (file.exists) file.delete();
      file.create();
      file.write(csv);

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'text/csv',
          dialogTitle: 'Export workout history',
          UTI: 'public.comma-separated-values-text',
        });
      } else {
        Alert.alert('Export ready', `${rows} sets saved to ${file.uri}`);
      }
    } catch (e) {
      Alert.alert('Export failed', String(e));
    } finally {
      setExporting(false);
    }
  }

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} hitSlop={HIT} style={s.headerBtn}>
          <Text style={s.backText}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle}>PROGRESS</Text>
        <View style={s.headerBtn} />
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.GREEN} /></View>
      ) : !hasAnyData ? (
        <View style={s.center}>
          <Text style={s.emptyTitle}>Nothing to chart yet</Text>
          <Text style={s.emptyBody}>Finish a few workouts and your volume and strength trends will show up here.</Text>
        </View>
      ) : (
        <ScrollView style={s.scroll} contentContainerStyle={s.scrollContent} showsVerticalScrollIndicator={false}>

          {/* ── Weekly volume ── */}
          <View style={s.card}>
            <Text style={s.cardTitle}>WEEKLY VOLUME</Text>
            <Text style={s.cardSub}>Total {unitLabel(U)} lifted per week — last 8 weeks</Text>
            {weeks.map((w, i) => (
              <View key={i} style={s.volRow}>
                <Text style={s.volLabel}>
                  {MONTH_SHORT[w.weekStart.getMonth()]} {w.weekStart.getDate()}
                </Text>
                <View style={s.volTrack}>
                  <View style={[s.volFill, { width: `${Math.max(2, (w.volume / maxVol) * 100)}%` as any }, w.volume === 0 && { backgroundColor: 'transparent' }]} />
                </View>
                <Text style={s.volValue}>
                  {w.volume > 0 ? `${(toDisplay(w.volume, U) / 1000).toFixed(1)}k` : '—'}
                </Text>
              </View>
            ))}
          </View>

          {/* ── Strength trends ── */}
          <View style={s.card}>
            <Text style={s.cardTitle}>STRENGTH TRENDS</Text>
            <Text style={s.cardSub}>Estimated 1RM on your most-trained lifts</Text>
            {lifts.length === 0 ? (
              <Text style={s.emptyBody}>Log the same lift a few times to see trends.</Text>
            ) : lifts.map(l => {
              const delta = l.prevE1RM != null ? l.currentE1RM - l.prevE1RM : null;
              const up = (delta ?? 0) > 0;
              const flat = delta === 0;
              return (
                <TouchableOpacity
                  key={l.variationId}
                  style={s.liftRow}
                  activeOpacity={onOpenExercise ? 0.6 : 1}
                  onPress={() => onOpenExercise?.(l.variationId)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={s.liftName} numberOfLines={1}>{l.name}</Text>
                    <Text style={s.liftMeta}>{l.sessionsLogged} sessions</Text>
                  </View>
                  <Text style={s.liftE1rm}>{Math.round(toDisplay(l.currentE1RM, U))} {unitLabel(U)}</Text>
                  {delta != null && (
                    <View style={[s.deltaChip, up ? s.deltaUp : flat ? s.deltaFlat : s.deltaDown]}>
                      <Text style={[s.deltaText, up ? s.deltaTextUp : flat ? s.deltaTextFlat : s.deltaTextDown]}>
                        {up ? '▲' : flat ? '–' : '▼'} {Math.abs(Math.round(toDisplay(delta, U)))}
                      </Text>
                    </View>
                  )}
                  {onOpenExercise && <Ionicons name="chevron-forward" size={14} color={C.DIM} style={{ marginLeft: 6 }} />}
                </TouchableOpacity>
              );
            })}
            <Text style={s.footnote}>
              e1RM = estimated one-rep max (Epley). Change vs ~4 weeks ago.
              {onOpenExercise ? ' Tap a lift for its full history.' : ''}
            </Text>
          </View>

          {/* ── Export ── */}
          <TouchableOpacity style={s.exportBtn} onPress={handleExport} disabled={exporting} activeOpacity={0.8}>
            <Ionicons name="download-outline" size={18} color={C.GREEN} style={{ marginRight: 8 }} />
            <Text style={s.exportBtnText}>
              {exporting ? 'Preparing…' : 'Export history as CSV'}
            </Text>
          </TouchableOpacity>
          <Text style={s.exportHint}>
            Your workouts live only on this phone. Export a backup you can keep.
          </Text>

          <View style={{ height: 40 }} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const HIT = { top: 12, bottom: 12, left: 12, right: 12 };


const makeStyles = (C: UiPalette) => StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.BG },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 8 },

  header:      { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  headerBtn:   { minWidth: 60 },
  backText:    { color: C.GREEN, fontSize: 16 },
  headerTitle: { flex: 1, textAlign: 'center', color: C.TEXT, fontSize: 13, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 2 },

  card:      { backgroundColor: C.SURF, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: C.BORDER, marginBottom: 14 },
  cardTitle: { color: C.TEXT, fontSize: 12, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.5 },
  cardSub:   { color: C.DIM2, fontSize: 12, marginTop: 3, marginBottom: 14 },

  volRow:   { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  volLabel: { color: C.DIM2, fontSize: 11, width: 46, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  volTrack: { flex: 1, height: 16, backgroundColor: C.SURF2, borderRadius: 5, overflow: 'hidden' },
  volFill:  { height: 16, backgroundColor: C.GREEN + 'cc', borderRadius: 5 },
  volValue: { color: C.TEXT, fontSize: 11, width: 44, textAlign: 'right', fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },

  liftRow:  { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.BORDER },
  liftName: { color: C.TEXT, fontSize: 14, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  liftMeta: { color: C.DIM, fontSize: 11, marginTop: 2 },
  liftE1rm: { color: C.TEXT, fontSize: 16, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },

  deltaChip:     { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, borderWidth: 1, minWidth: 52, alignItems: 'center' },
  deltaUp:       { backgroundColor: C.GREEN + '18', borderColor: C.GREEN + '55' },
  deltaDown:     { backgroundColor: C.RED + '18', borderColor: C.RED + '55' },
  deltaFlat:     { backgroundColor: C.SURF2, borderColor: C.BORDER },
  deltaText:     { fontSize: 11, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },
  deltaTextUp:   { color: C.GREEN },
  deltaTextDown: { color: C.RED },
  deltaTextFlat: { color: C.DIM2 },

  footnote: { color: C.DIM, fontSize: 10, marginTop: 12 },

  exportBtn:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: C.SURF, borderRadius: 12, borderWidth: 1, borderColor: C.GREEN + '55', paddingVertical: 14 },
  exportBtnText: { color: C.GREEN, fontSize: 15, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  exportHint:    { color: C.DIM, fontSize: 11, textAlign: 'center', marginTop: 8, lineHeight: 16 },

  emptyTitle: { color: C.TEXT, fontSize: 16, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginBottom: 8, textAlign: 'center' },
  emptyBody:  { color: C.DIM2, fontSize: 13, textAlign: 'center', lineHeight: 20 },
});
