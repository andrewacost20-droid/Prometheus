import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { getLlmKey, setLlmKey } from './db/coachVoice';
import { useFonts, Archivo_600SemiBold, Archivo_800ExtraBold } from '@expo-google-fonts/archivo';
import { StatusBar } from 'expo-status-bar';
import { useScheme } from './useTheme';
import { initDatabase } from './db/migrations';
import { getProfile, UserProfile } from './db/profile';
import { resetAllUserData } from './db/reset';
import { findUnfinishedSession, loadSessionForResume, type ResumeData } from './db/resume';
import { completeSession, pruneUndoneSets, discardSession } from './db/workout';
import { getNextSession, getProgramDays, getSessionForDay, WorkoutPlan } from './db/program';
import HistoryScreen from './screens/HistoryScreen';
import WorkoutScreen from './screens/WorkoutScreen';
import EditWorkoutScreen from './screens/EditWorkoutScreen';
import OnboardingScreen from './screens/OnboardingScreen';
import ProgressScreen from './screens/ProgressScreen';
import PrivacyScreen from './screens/PrivacyScreen';
import SettingsScreen from './screens/SettingsScreen';
import WelcomeScreen from './screens/WelcomeScreen';
import LibraryScreen from './screens/LibraryScreen';
import ExerciseDetailScreen from './screens/ExerciseDetailScreen';
import type { UiPalette } from './theme';
import { usePalette, useThemedStyles } from './useTheme';

type Screen = 'history' | 'workout' | 'edit' | 'onboarding' | 'progress' | 'privacy' | 'settings' | 'welcome' | 'library' | 'exercise';

export default function App() {
  const scheme = useScheme();
  const [fontsLoaded] = useFonts({ Archivo_600SemiBold, Archivo_800ExtraBold });
  const s = useThemedStyles(makeStyles);
  const [ready, setReady]                 = useState(false);
  const [error, setError]                 = useState<string | null>(null);
  const [screen, setScreen]               = useState<Screen>('history');
  const [historyKey, setHistoryKey]       = useState(0);
  const [editSessionId, setEditSessionId] = useState<string | null>(null);
  const [profile, setProfile]             = useState<UserProfile | null>(null);
  const [pendingPlan, setPendingPlan]     = useState<WorkoutPlan | null>(null);
  const [pendingDate, setPendingDate]     = useState<Date | undefined>(undefined);
  const [resumeData, setResumeData]       = useState<ResumeData | null>(null);
  // Exercise detail is reachable from several places, so remember where to
  // return to rather than always dumping the user on one screen.
  const [detailId, setDetailId]           = useState<string | null>(null);
  const [detailBack, setDetailBack]       = useState<Screen>('library');
  const [planLoading, setPlanLoading]     = useState(false);

  // AI voice settings (dev: direct API key — a public build must use a proxy)
  const [voiceVisible, setVoiceVisible]   = useState(false);
  const [voiceKey, setVoiceKey]           = useState('');
  const [voiceHasKey, setVoiceHasKey]     = useState(false);

  // Session picker for backfill (add workout to past day)
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pickerDate, setPickerDate]       = useState<Date | null>(null);
  const [pickerDays, setPickerDays]       = useState<Array<{ id: string; name: string }>>([]);

  useEffect(() => {
    (async () => {
      try {
        await initDatabase();
        const saved = await getProfile();
        setProfile(saved);
        setScreen('welcome'); // cold launch → greeting (new user or returning)
        setReady(true);

        // ── Crash recovery: an unfinished session means the app died mid-workout ──
        if (saved) {
          const orphan = await findUnfinishedSession();
          if (orphan && orphan.loggedSets > 0) {
            const when = orphan.startedAt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
            Alert.alert(
              'Unfinished workout',
              `${orphan.name} from ${when} has ${orphan.loggedSets} set${orphan.loggedSets !== 1 ? 's' : ''} logged but was never finished.`,
              [
                {
                  text: 'Resume',
                  onPress: async () => {
                    const data = await loadSessionForResume(orphan.sessionId);
                    if (!data) { Alert.alert('Could not resume', 'That workout could not be rebuilt.'); return; }
                    setResumeData(data);
                    // Resuming a crashed session: no cardio prescription, the
                    // point is to finish the sets that were already logged.
                    setPendingPlan({ programDayId: data.programDayId ?? '', sessionName: data.sessionName, exercises: [], cardio: null, cardioAlts: [] });
                    setScreen('workout');
                  },
                },
                {
                  text: 'Save as-is',
                  onPress: async () => {
                    await pruneUndoneSets(orphan.sessionId);
                    await completeSession(orphan.sessionId);
                    setHistoryKey(k => k + 1);
                  },
                },
                {
                  text: 'Discard',
                  style: 'destructive',
                  onPress: async () => {
                    await discardSession(orphan.sessionId);
                    setHistoryKey(k => k + 1);
                  },
                },
              ],
            );
          } else if (orphan) {
            // Nothing was logged — clean it up silently
            await discardSession(orphan.sessionId);
          }
        }
      } catch (e) {
        setError(String(e));
      }
    })();
  }, []);

  async function handleAddWorkout(date: Date) {
    if (!profile?.activeProgramId) {
      Alert.alert('No program yet', 'Finish the coach setup to generate your first program.');
      return;
    }
    try {
      const days = await getProgramDays(profile.activeProgramId);
      if (days.length === 0) {
        Alert.alert('Error', 'No sessions found in your program.');
        return;
      }
      // Noon of the selected day — ensures calendar sameDay() match regardless of timezone
      const targetDate = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
      setPickerDate(targetDate);
      setPickerDays(days);
      setPickerVisible(true);
    } catch (e) {
      Alert.alert('Error', String(e));
    }
  }

  async function handlePickSession(dayId: string) {
    setPickerVisible(false);
    if (!pickerDate) return;
    try {
      const plan = await getSessionForDay(dayId);
      if (!plan || plan.exercises.length === 0) {
        Alert.alert(
          'No exercises available',
          'This session has no exercises that match your equipment. Try re-running the coach setup.',
        );
        return;
      }
      setPendingPlan(plan);
      setPendingDate(pickerDate);
      setScreen('workout');
    } catch (e) {
      Alert.alert('Error loading session', String(e));
    }
  }

  // ── Coach button opens the settings screen ──
  async function handleCoachTap() {
    setVoiceHasKey(!!(await getLlmKey()));
    setScreen('settings');
  }

  async function handleStartWorkout() {
    if (!profile?.activeProgramId) {
      Alert.alert(
        'No program yet',
        'Finish the coach setup to generate your first program.',
        [
          { text: 'Set up now', onPress: () => setScreen('onboarding') },
          { text: 'Cancel', style: 'cancel' },
        ],
      );
      return;
    }

    setPlanLoading(true);
    try {
      const plan = await getNextSession(profile.activeProgramId);
      if (!plan || plan.exercises.length === 0) {
        Alert.alert(
          'No exercises available',
          'Your next session has no exercises that match your equipment. Try re-running the coach setup.',
        );
        return;
      }
      setPendingPlan(plan);
      setScreen('workout');
    } catch (e) {
      Alert.alert('Error loading workout', String(e));
    } finally {
      setPlanLoading(false);
    }
  }

  if (error) {
    return (
      <View style={s.center}>
        <Text style={s.error}>DB init failed:{'\n'}{error}</Text>
      </View>
    );
  }

  if (!ready || !fontsLoaded) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color="#FF7043" />
        <Text style={s.hint}>Loading…</Text>
      </View>
    );
  }

  if (screen === 'onboarding') {
    return (
      <OnboardingScreen
        initialProfile={profile ?? undefined}
        onComplete={async () => {
          const saved = await getProfile();
          setProfile(saved);
          setHistoryKey(k => k + 1);
          setScreen('history');
        }}
      />
    );
  }

  if (screen === 'workout' && pendingPlan) {
    return (
      <WorkoutScreen
        plan={pendingPlan}
        profile={profile!}
        targetDate={pendingDate}
        resume={resumeData ?? undefined}
        onExit={() => {
          setPendingPlan(null);
          setPendingDate(undefined);
          setResumeData(null);
          setHistoryKey(k => k + 1);
          setScreen('history');
        }}
      />
    );
  }

  if (screen === 'welcome') {
    // New user → the greeting leads into intake. Returning user → it holds for a
    // beat (or a tap) and drops them on their history.
    return (
      <WelcomeScreen
        returning={!!profile}
        // Functional update: crash recovery can fire its "Resume workout?" alert
        // while the greeting is still up. If the user resumed, the screen has
        // already moved on and the auto-advance must not yank them back.
        onStart={() => setScreen(prev => (prev === 'welcome' ? (profile ? 'history' : 'onboarding') : prev))}
      />
    );
  }

  if (screen === 'library' && profile) {
    return (
      <LibraryScreen
        profile={profile}
        onBack={() => setScreen('history')}
        onOpenExercise={id => { setDetailId(id); setDetailBack('library'); setScreen('exercise'); }}
      />
    );
  }

  if (screen === 'exercise' && detailId) {
    return (
      <ExerciseDetailScreen
        variationId={detailId}
        units={(profile?.units as any) ?? 'lb'}
        onBack={() => setScreen(detailBack)}
      />
    );
  }

  if (screen === 'settings') {
    return (
      <SettingsScreen
        profile={profile}
        hasAiKey={voiceHasKey}
        onBack={() => setScreen('history')}
        onEditPlan={() => setScreen('onboarding')}
        onAiVoice={() => setVoiceVisible(true)}
        onPrivacy={() => setScreen('privacy')}
        onLibrary={() => setScreen('library')}
        onExport={() => setScreen('progress')}
        onUnitsChanged={async () => { setProfile(await getProfile()); setHistoryKey(k => k + 1); }}
        onRestored={async () => { setProfile(await getProfile()); setHistoryKey(k => k + 1); setScreen('history'); }}
        onReset={async () => {
          try {
            await resetAllUserData();
            setProfile(null); setPendingPlan(null); setPendingDate(undefined);
            setEditSessionId(null); setResumeData(null);
            setHistoryKey(k => k + 1); setScreen('onboarding');
          } catch (e) { Alert.alert('Reset failed', String(e)); }
        }}
      />
    );
  }

  if (screen === 'privacy') {
    return <PrivacyScreen hasAiKey={voiceHasKey} onBack={() => setScreen('history')} />;
  }

  if (screen === 'progress') {
    return (
      <ProgressScreen
        profile={profile}
        onBack={() => setScreen('history')}
        onOpenExercise={id => { setDetailId(id); setDetailBack('progress'); setScreen('exercise'); }}
      />
    );
  }

  if (screen === 'edit' && editSessionId) {
    return (
      <EditWorkoutScreen
        sessionId={editSessionId}
        onDone={() => { setHistoryKey(k => k + 1); setScreen('history'); }}
      />
    );
  }

  return (
    <>
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
      <HistoryScreen
        key={historyKey}
        onStartWorkout={handleStartWorkout}
        onEditSession={(id) => { setEditSessionId(id); setScreen('edit'); }}
        onSetupCoach={handleCoachTap}
        onAddWorkout={handleAddWorkout}
        onOpenProgress={() => setScreen('progress')}
        onDeloadChanged={async () => { setProfile(await getProfile()); setHistoryKey(k => k + 1); }}
        profile={profile}
        startingWorkout={planLoading}
      />

      {/* AI voice settings */}
      <Modal
        visible={voiceVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setVoiceVisible(false)}
      >
        <View style={s.pickerOverlay}>
          <View style={s.pickerSheet}>
            <Text style={s.pickerTitle}>AI coach voice</Text>
            <Text style={s.pickerSubtitle}>
              {voiceHasKey
                ? 'AI voice is ON. The daily brief is written by Claude from your training data.'
                : 'Paste an Anthropic API key (console.anthropic.com) and your daily brief and coach chat get written by Claude. Your workout summary, including any notes you write, is sent to the Anthropic API to generate them, and is not used for training. Without a key, the coach runs fully offline.'}
            </Text>
            <TextInput
              style={s.voiceInput}
              placeholder={voiceHasKey ? '••••••••  (paste a new key to replace)' : 'sk-ant-…'}
              placeholderTextColor="#555"
              value={voiceKey}
              onChangeText={setVoiceKey}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />
            <TouchableOpacity
              style={[s.pickerOption, { backgroundColor: '#FF7043', opacity: voiceKey.trim() ? 1 : 0.4 }]}
              disabled={!voiceKey.trim()}
              onPress={async () => {
                await setLlmKey(voiceKey);
                setVoiceVisible(false);
                setHistoryKey(k => k + 1); // regenerate the brief
              }}
            >
              <Text style={[s.pickerOptionText, { color: '#15181A', textAlign: 'center' }]}>Save key</Text>
            </TouchableOpacity>
            {voiceHasKey && (
              <TouchableOpacity
                style={s.pickerOption}
                onPress={async () => {
                  await setLlmKey('');
                  setVoiceVisible(false);
                  setHistoryKey(k => k + 1);
                }}
              >
                <Text style={[s.pickerOptionText, { color: '#FF5F52', textAlign: 'center' }]}>Turn off and remove key</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={s.pickerCancel} onPress={() => setVoiceVisible(false)}>
              <Text style={s.pickerCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Session picker for backfill */}
      <Modal
        visible={pickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerVisible(false)}
      >
        <View style={s.pickerOverlay}>
          <View style={s.pickerSheet}>
            <Text style={s.pickerTitle}>
              {pickerDate?.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
            </Text>
            <Text style={s.pickerSubtitle}>Which session did you do?</Text>
            {pickerDays.map(day => (
              <TouchableOpacity
                key={day.id}
                style={s.pickerOption}
                onPress={() => handlePickSession(day.id)}
                activeOpacity={0.7}
              >
                <Text style={s.pickerOptionText}>{day.name}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={s.pickerCancel} onPress={() => setPickerVisible(false)}>
              <Text style={s.pickerCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const makeStyles = (C: UiPalette) => StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.INPUT },
  hint:   { color: C.DIM, marginTop: 14, fontSize: 14 },
  error:  { color: '#f55', fontSize: 13, padding: 24, textAlign: 'center' },

  pickerOverlay:     { flex: 1, backgroundColor: C.SCRIM, justifyContent: 'flex-end' },
  pickerSheet:       { backgroundColor: C.SURF, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 40 },
  pickerTitle:       { color: C.TEXT, fontSize: 16, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', textAlign: 'center', marginBottom: 4 },
  pickerSubtitle:    { color: C.DIM2, fontSize: 13, textAlign: 'center', marginBottom: 20 },
  pickerOption:      { backgroundColor: C.STEPPER, borderRadius: 12, paddingVertical: 16, paddingHorizontal: 20, marginBottom: 10 },
  pickerOptionText:  { color: C.TEXT, fontSize: 15, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  pickerCancel:      { paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  pickerCancelText:  { color: C.DIM2, fontSize: 14 },

  voiceInput: { backgroundColor: C.STEPPER, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, color: C.TEXT, fontSize: 14, marginBottom: 12, borderWidth: 1, borderColor: '#333' },
});
