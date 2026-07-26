import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { getLlmKey, setLlmKey } from './db/coachVoice';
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

type Screen = 'history' | 'workout' | 'edit' | 'onboarding' | 'progress';

export default function App() {
  const [ready, setReady]                 = useState(false);
  const [error, setError]                 = useState<string | null>(null);
  const [screen, setScreen]               = useState<Screen>('history');
  const [historyKey, setHistoryKey]       = useState(0);
  const [editSessionId, setEditSessionId] = useState<string | null>(null);
  const [profile, setProfile]             = useState<UserProfile | null>(null);
  const [pendingPlan, setPendingPlan]     = useState<WorkoutPlan | null>(null);
  const [pendingDate, setPendingDate]     = useState<Date | undefined>(undefined);
  const [resumeData, setResumeData]       = useState<ResumeData | null>(null);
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
        if (!saved) setScreen('onboarding');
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
                    setPendingPlan({ programDayId: data.programDayId ?? '', sessionName: data.sessionName, exercises: [] });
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

  // ── Coach button: adjust the current plan, or wipe everything and start
  //    from a blank intake (demo/dev reset) ─────────────────────────────────
  function handleCoachTap() {
    Alert.alert(
      'Coach',
      'What would you like to do?',
      [
        { text: 'Adjust my plan', onPress: () => setScreen('onboarding') },
        {
          text: 'AI coach voice…',
          onPress: async () => {
            const k = await getLlmKey();
            setVoiceHasKey(!!k);
            setVoiceKey('');
            setVoiceVisible(true);
          },
        },
        {
          text: 'Start fresh…',
          style: 'destructive',
          onPress: () => Alert.alert(
            'Start fresh?',
            'This erases your profile, program, and ALL workout history. The app returns to a blank intake.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Erase everything',
                style: 'destructive',
                onPress: async () => {
                  try {
                    await resetAllUserData();
                    setProfile(null);
                    setPendingPlan(null);
                    setPendingDate(undefined);
                    setEditSessionId(null);
                    setHistoryKey(k => k + 1);
                    setScreen('onboarding');
                  } catch (e) {
                    Alert.alert('Reset failed', String(e));
                  }
                },
              },
            ],
          ),
        },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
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

  if (!ready) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color="#22c55e" />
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

  if (screen === 'progress') {
    return <ProgressScreen onBack={() => setScreen('history')} />;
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
      <HistoryScreen
        key={historyKey}
        onStartWorkout={handleStartWorkout}
        onEditSession={(id) => { setEditSessionId(id); setScreen('edit'); }}
        onSetupCoach={handleCoachTap}
        onAddWorkout={handleAddWorkout}
        onOpenProgress={() => setScreen('progress')}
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
                : 'Paste an Anthropic API key (console.anthropic.com) and the daily brief gets written by Claude. Costs well under $1/month. Without a key, the built-in coach voice is used.'}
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
              style={[s.pickerOption, { backgroundColor: '#22c55e', opacity: voiceKey.trim() ? 1 : 0.4 }]}
              disabled={!voiceKey.trim()}
              onPress={async () => {
                await setLlmKey(voiceKey);
                setVoiceVisible(false);
                setHistoryKey(k => k + 1); // regenerate the brief
              }}
            >
              <Text style={[s.pickerOptionText, { color: '#000', textAlign: 'center' }]}>Save key</Text>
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
                <Text style={[s.pickerOptionText, { color: '#f87171', textAlign: 'center' }]}>Turn off and remove key</Text>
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

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0d0d0d' },
  hint:   { color: '#666', marginTop: 14, fontSize: 14 },
  error:  { color: '#f55', fontSize: 13, padding: 24, textAlign: 'center' },

  pickerOverlay:     { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  pickerSheet:       { backgroundColor: '#1a1a1a', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 40 },
  pickerTitle:       { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center', marginBottom: 4 },
  pickerSubtitle:    { color: '#888', fontSize: 13, textAlign: 'center', marginBottom: 20 },
  pickerOption:      { backgroundColor: '#262626', borderRadius: 12, paddingVertical: 16, paddingHorizontal: 20, marginBottom: 10 },
  pickerOptionText:  { color: '#fff', fontSize: 15, fontWeight: '600' },
  pickerCancel:      { paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  pickerCancelText:  { color: '#888', fontSize: 14 },

  voiceInput: { backgroundColor: '#262626', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, color: '#fff', fontSize: 14, marginBottom: 12, borderWidth: 1, borderColor: '#333' },
});
