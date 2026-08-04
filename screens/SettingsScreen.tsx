import React, { useState, useEffect } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, SafeAreaView, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { UiPalette } from '../theme';
import { usePalette, useThemedStyles, useThemePref, type ThemePref } from '../useTheme';
import type { UserProfile } from '../db/profile';
import { warmupsEnabled, setWarmupsEnabled } from '../db/warmupPrefs';
import { saveUnits, setReminderHour, saveActiveProgramId } from '../db/profile';
import { generateProgramForProfile } from '../db/program';
import { unitsOf, type Units } from '../units';
import {
  notificationsEnabled, setNotificationsEnabled, requestPermission,
  scheduleTrainingReminders, cancelTrainingReminders,
} from '../notifications';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { buildBackup, validateBackup, restoreBackup } from '../db/backup';

/**
 * The app's real settings surface. Everything that used to live in a native
 * alert popup now has a home, plus the things a shipped app is expected to
 * have: units, profile summary, data controls, and a version line.
 */

interface Props {
  profile: UserProfile | null;
  hasAiKey: boolean;
  onBack: () => void;
  onEditPlan: () => void;
  onAiVoice: () => void;
  onPrivacy: () => void;
  onLibrary: () => void;
  onExport: () => void;
  onReset: () => void;
  onUnitsChanged: () => void;
  onRestored: () => void;
}

const GOAL_LABEL: Record<string, string> = {
  hypertrophy: 'Build muscle', strength: 'Get stronger',
  fat_loss: 'Lose fat', general: 'General fitness',
};

export default function SettingsScreen({
  profile, hasAiKey, onBack, onEditPlan, onAiVoice, onPrivacy, onLibrary, onExport, onReset, onUnitsChanged, onRestored,
}: Props) {
  const C = usePalette();
  const s = useThemedStyles(makeStyles);
  const [units, setUnits] = useState<Units>(unitsOf(profile?.units));
  const { pref, setPref } = useThemePref();
  const [warmups, setWarmups] = useState(true);
  const [notify, setNotify] = useState(false);

  useEffect(() => { notificationsEnabled().then(setNotify); }, []);

  const [rebuilding, setRebuilding] = useState(false);

  /**
   * Rebuild the program from the CURRENT profile, without re-asking anything.
   *
   * Programs are written to the database once, at setup. That means an app
   * update which improves the templates — new exercise slots, better ordering —
   * reaches new users immediately and never reaches existing ones, whose rows
   * were fixed months earlier. The only escape was re-running the whole intake
   * and retyping every answer.
   *
   * Safe to run: this ends the old program (sets endedAt) and starts a new one.
   * Logged sessions and sets live in separate tables and are untouched, so
   * history and progression baselines survive intact.
   */
  async function rebuildProgram() {
    if (!profile) return;
    Alert.alert(
      'Rebuild my program?',
      "Your answers stay the same — this just regenerates your workouts using the latest coaching updates.\n\nYour logged history and progress are kept.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Rebuild',
          onPress: async () => {
            try {
              setRebuilding(true);
              const newId = await generateProgramForProfile(profile, profile.activeProgramId ?? null);
              await saveActiveProgramId(newId);
              onRestored();   // same refresh path a backup restore uses
              Alert.alert('Done', 'Your program has been rebuilt.');
            } catch {
              Alert.alert('Something went wrong', 'Your existing program is unchanged.');
            } finally {
              setRebuilding(false);
            }
          },
        },
      ],
    );
  }

  async function toggleNotify() {
    if (notify) {
      await setNotificationsEnabled(false);
      await cancelTrainingReminders();
      setNotify(false);
      return;
    }
    const granted = await requestPermission();
    await setNotificationsEnabled(granted);
    setNotify(granted);
    if (granted) await scheduleTrainingReminders(profile?.trainingDays ?? '', profile?.reminderHour ?? 17);
    else Alert.alert('Notifications are off', 'Enable them for Prometheus in your phone settings, then try again.');
  }

  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);

  // ── Back up: write a JSON file and hand it to the share sheet, so the
  //    user can drop it in iCloud Drive / Files / email. Their storage. ──
  async function handleBackup() {
    if (busy) return;
    setBusy('backup');
    try {
      const backup = await buildBackup();
      const stamp = new Date().toISOString().slice(0, 10);
      const file = new File(Paths.cache, `prometheus-backup-${stamp}.json`);
      if (file.exists) file.delete();
      file.create();
      file.write(JSON.stringify(backup));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'application/json',
          dialogTitle: 'Save your Prometheus backup',
          UTI: 'public.json',
        });
      } else {
        Alert.alert('Backup ready', `Saved to ${file.uri}`);
      }
    } catch (e) {
      Alert.alert('Backup failed', String(e));
    } finally {
      setBusy(null);
    }
  }

  async function handleRestore() {
    if (busy) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'public.json', '*/*'] });
      if (picked.canceled || !picked.assets?.[0]) return;

      setBusy('restore');
      const raw = JSON.parse(await new File(picked.assets[0].uri).text());
      const check = validateBackup(raw);
      if (!check.ok) { Alert.alert('Can\'t use that file', check.reason); return; }

      const made = new Date(check.file.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      Alert.alert(
        'Restore this backup?',
        `From ${made} — ${check.file.counts.sessions} workouts, ${check.file.counts.sets} sets.\n\nThis REPLACES everything currently on this phone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Replace my data',
            style: 'destructive',
            onPress: async () => {
              try {
                await restoreBackup(check.file);
                Alert.alert('Restored', 'Your training history is back.');
                onRestored();
              } catch (e) {
                Alert.alert('Restore failed', String(e));
              }
            },
          },
        ],
      );
    } catch (e) {
      Alert.alert('Restore failed', String(e));
    } finally {
      setBusy(null);
    }
  }

  async function pickUnits(u: Units) {
    if (u === units) return;
    setUnits(u);
    await saveUnits(u);
    onUnitsChanged();
  }

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} hitSlop={HIT} style={s.headerBtn}>
          <Text style={s.backText}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle}>SETTINGS</Text>
        <View style={s.headerBtn} />
      </View>

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>

        {/* ── Appearance ── */}
        <Text style={s.sectionLabel}>APPEARANCE</Text>
        <View style={s.segment}>
          {([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as [ThemePref, string][]).map(([v, label]) => (
            <TouchableOpacity
              key={v}
              style={[s.segmentBtn, pref === v && s.segmentBtnOn]}
              onPress={() => setPref(v)}
              activeOpacity={0.8}
            >
              <Text style={[s.segmentText, pref === v && s.segmentTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={s.hint}>System follows your phone's light/dark setting.</Text>

        {/* ── Units ── */}
        <Text style={s.sectionLabel}>UNITS</Text>
        <View style={s.segment}>
          {(['lb', 'kg'] as Units[]).map(u => (
            <TouchableOpacity
              key={u}
              style={[s.segmentBtn, units === u && s.segmentBtnOn]}
              onPress={() => pickUnits(u)}
              activeOpacity={0.8}
            >
              <Text style={[s.segmentText, units === u && s.segmentTextOn]}>
                {u === 'lb' ? 'Pounds' : 'Kilograms'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={s.hint}>
          Your history is stored in one unit and converted for display, so switching back and forth
          never changes your records.
        </Text>

        {/* ── Your plan ── */}
        <Text style={s.sectionLabel}>YOUR PLAN</Text>
        <View style={s.card}>
          <Line s={s} label="Goal"       value={GOAL_LABEL[profile?.goal ?? ''] ?? '—'} />
          <Line s={s} label="Days / week" value={profile?.daysPerWeek ? `${profile.daysPerWeek}` : '—'} />
          <Line s={s} label="Experience" value={profile?.experience ?? '—'} />
          <Line s={s} label="Session"    value={profile?.sessionMinutes ? `${profile.sessionMinutes} min` : 'No limit'} />
          <Line s={s} label="Limitations" value={profile?.injuries ? profile.injuries.replace(/_/g, ' ').split(',').join(', ') : 'None'} isLast />
        </View>
        <Row s={s} C={C} icon="create-outline" title="Adjust my plan" sub="Re-run the coach setup" onPress={onEditPlan} />
        <Row
          s={s} C={C} icon="refresh-outline"
          title={rebuilding ? 'Rebuilding…' : 'Rebuild my program'}
          sub="Keep your answers, regenerate your workouts with the latest coaching updates"
          onPress={rebuilding ? () => {} : rebuildProgram}
        />
        <Row s={s} C={C} icon="barbell-outline" title="Exercise library" sub="Browse everything, or add your own" onPress={onLibrary} />
        {/* Warm-ups are guidance, not logged work — they never count toward
            volume or progression. Off is a legitimate choice for anyone who
            warms up their own way. */}
        <Row
          s={s} C={C} icon={warmups ? 'flame' : 'flame-outline'}
          title={warmups ? 'Warm-up sets on' : 'Warm-up sets off'}
          sub={warmups
            ? 'Ramp sets before your first heavy lift, plus a primer on later ones'
            : "You'll go straight to working sets"}
          onPress={async () => { const next = !warmups; setWarmups(next); await setWarmupsEnabled(next); }}
        />

        {/* ── Notifications ── */}
        <Text style={s.sectionLabel}>NOTIFICATIONS</Text>
        <Row
          s={s} C={C} icon={notify ? 'notifications' : 'notifications-off-outline'}
          title={notify ? 'Notifications on' : 'Notifications off'}
          sub={notify
            ? 'Rest timer alerts and training-day reminders'
            : 'Turn on for rest alerts and training-day reminders'}
          onPress={toggleNotify}
        />

        {/* Reminder time is changeable here, not just at intake — training
            schedules move, and being stuck with the time you picked once is
            how a useful nudge becomes an ignored one. */}
        {notify && (
          <View style={s.hourBlock}>
            <Text style={s.hourBlockLabel}>REMIND ME AT</Text>
            <View style={s.hourGrid}>
              {[5, 6, 7, 8, 9, 11, 12, 15, 16, 17, 18, 19, 20].map(h => {
                const label = h === 12 ? '12pm' : h < 12 ? `${h}am` : `${h - 12}pm`;
                const on = (profile?.reminderHour ?? 17) === h;
                return (
                  <TouchableOpacity
                    key={h}
                    style={[s.hourChip, on && s.hourChipOn]}
                    activeOpacity={0.7}
                    onPress={async () => {
                      await setReminderHour(h);
                      await scheduleTrainingReminders(profile?.trainingDays ?? '', h);
                      onUnitsChanged();   // reloads the profile in App
                    }}
                  >
                    <Text style={[s.hourChipText, on && s.hourChipTextOn]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* ── Coach ── */}
        <Text style={s.sectionLabel}>COACH</Text>
        <Row
          s={s} C={C} icon="sparkles-outline"
          title="AI coach voice"
          sub={hasAiKey ? 'On — briefs and chat written by Claude' : 'Off — using the built-in coach voice'}
          onPress={onAiVoice}
        />

        {/* ── Data ── */}
        <Text style={s.sectionLabel}>YOUR DATA</Text>
        <Row
          s={s} C={C} icon="cloud-upload-outline"
          title={busy === 'backup' ? 'Preparing backup…' : 'Back up my data'}
          sub="Save a full backup to iCloud Drive, Files, or email"
          onPress={handleBackup}
        />
        <Row
          s={s} C={C} icon="cloud-download-outline"
          title={busy === 'restore' ? 'Restoring…' : 'Restore from backup'}
          sub="Replace everything on this phone with a saved backup"
          onPress={handleRestore}
        />
        <Row s={s} C={C} icon="document-text-outline" title="Export as CSV" sub="Spreadsheet of every set you've logged" onPress={onExport} />
        <Row s={s} C={C} icon="shield-checkmark-outline" title="Privacy & safety" sub="What's stored, what's sent, and what this app is not" onPress={onPrivacy} />
        <Row
          s={s} C={C} icon="trash-outline" tone="danger"
          title="Erase everything"
          sub="Delete your profile, program, and all history"
          onPress={() => Alert.alert(
            'Erase everything?',
            'This deletes your profile, program, and ALL workout history on this device. Export a backup first if you want to keep it.',
            [{ text: 'Cancel', style: 'cancel' }, { text: 'Erase', style: 'destructive', onPress: onReset }],
          )}
        />

        <Text style={s.version}>Prometheus 1.0.0</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Line({ s, label, value, isLast }: { s: any; label: string; value: string; isLast?: boolean }) {
  return (
    <View style={[s.line, !isLast && s.lineBorder]}>
      <Text style={s.lineLabel}>{label}</Text>
      <Text style={s.lineValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function Row({ s, C, icon, title, sub, onPress, tone }: {
  s: any; C: UiPalette; icon: any; title: string; sub: string; onPress: () => void; tone?: 'danger';
}) {
  return (
    <TouchableOpacity style={s.row} onPress={onPress} activeOpacity={0.7}>
      <Ionicons name={icon} size={20} color={tone === 'danger' ? C.RED : C.GREEN} style={{ width: 26 }} />
      <View style={{ flex: 1 }}>
        <Text style={[s.rowTitle, tone === 'danger' && { color: C.RED }]}>{title}</Text>
        <Text style={s.rowSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={17} color={C.DIM} />
    </TouchableOpacity>
  );
}

const HIT = { top: 12, bottom: 12, left: 12, right: 12 };

const makeStyles = (C: UiPalette) => StyleSheet.create({
  root:        { flex: 1, backgroundColor: C.BG },
  header:      { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  headerBtn:   { minWidth: 60 },
  backText:    { color: C.GREEN, fontSize: 16 },
  headerTitle: { flex: 1, textAlign: 'center', color: C.TEXT, fontSize: 13, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.9 },

  content:      { paddingHorizontal: 16, paddingBottom: 48 },
  sectionLabel: { color: C.DIM, fontSize: 10, fontWeight: '600', fontFamily: 'Archivo_600SemiBold', letterSpacing: 1.4, marginTop: 26, marginBottom: 10 },

  segment:      { flexDirection: 'row', gap: 8 },
  segmentBtn:   { flex: 1, paddingVertical: 14, borderRadius: 8, borderWidth: 1, borderColor: C.BORDER, backgroundColor: C.SURF, alignItems: 'center' },
  segmentBtnOn: { backgroundColor: C.GREEN_BG, borderColor: C.GREEN_BD },
  segmentText:  { color: C.DIM2, fontSize: 15, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  segmentTextOn:{ color: C.GREEN },
  hint:         { color: C.DIM, fontSize: 12, lineHeight: 18, marginTop: 8 },

  card:       { backgroundColor: C.SURF, borderRadius: 14, borderWidth: 1, borderColor: C.BORDER, overflow: 'hidden' },
  line:       { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 13 },
  lineBorder: { borderBottomWidth: 1, borderBottomColor: C.BORDER },
  lineLabel:  { color: C.DIM2, fontSize: 13 },
  lineValue:  { color: C.TEXT, fontSize: 14, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', flexShrink: 1, marginLeft: 16, textTransform: 'capitalize' },

  row:      { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.SURF, borderRadius: 14, borderWidth: 1, borderColor: C.BORDER, paddingHorizontal: 16, paddingVertical: 14, marginTop: 8 },
  rowTitle: { color: C.TEXT, fontSize: 15, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  rowSub:   { color: C.DIM, fontSize: 12, marginTop: 2, lineHeight: 17 },

  hourBlock:      { marginTop: 14, marginBottom: 4 },
  hourBlockLabel: { color: C.DIM, fontSize: 10, letterSpacing: 1.2, marginBottom: 9, fontFamily: 'Archivo_800ExtraBold' },
  hourGrid:       { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  hourChip: {
    paddingHorizontal: 12, height: 34, justifyContent: 'center',
    borderRadius: 999, borderWidth: 1, borderColor: C.BORDER,
  },
  hourChipOn:     { borderColor: C.GREEN, backgroundColor: C.GREEN_BG },
  hourChipText:   { color: C.DIM2, fontSize: 13, fontFamily: 'Archivo_600SemiBold' },
  hourChipTextOn: { color: C.GREEN },
  version:  { color: C.DIM, fontSize: 12, textAlign: 'center', marginTop: 34 },
});
