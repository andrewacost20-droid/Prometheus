import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, TextInput,
  KeyboardAvoidingView, Platform, StyleSheet, SafeAreaView,
  Modal, Alert, Vibration, ActivityIndicator, Linking,
  Animated, PanResponder,
} from 'react-native';

/**
 * Drag-to-dismiss for bottom sheets. Spread `panHandlers` on the sheet's
 * grabber/header zone; apply `translateY` to the sheet's transform.
 */
function useSheetDrag(onDismiss: () => void) {
  const translateY = useRef(new Animated.Value(0)).current;
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  const responder = useRef(
    PanResponder.create({
      // Claim the touch immediately — taps on the grabber do nothing else,
      // and move-based claiming is unreliable on some devices.
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => { if (g.dy > 0) translateY.setValue(g.dy); },
      onPanResponderRelease: (_, g) => {
        if (g.dy > 110 || g.vy > 0.8) {
          Animated.timing(translateY, { toValue: 700, duration: 160, useNativeDriver: true })
            .start(() => { translateY.setValue(0); dismissRef.current(); });
        } else {
          Animated.spring(translateY, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateY, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  ).current;

  return { translateY, panHandlers: responder.panHandlers };
}
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { Ionicons } from '@expo/vector-icons';
import { SetRow } from '../components/workout/SetRow';
import { RestTimerBar } from '../components/workout/RestTimerBar';
import {
  createSession, completeSession, pruneUndoneSets, discardSession,
  createExerciseInSession, saveExerciseRating,
  createPlannedSet, completeSet, insertExtraSet, deleteSet,
} from '../db/workout';
import type { WorkoutPlan } from '../db/program';
import { getLastWeightForVariation, getNextSession } from '../db/program';
import type { UserProfile } from '../db/profile';
import { saveBarWeight } from '../db/profile';
import {
  getSuggestedSwaps, applySessionSwap, applyProgramSwap, calcSwapRepRange,
  calcSwapRestAndSets, type SwapSuggestion,
} from '../db/swap';
import { getExerciseInfo, videoSearchQuery, type ExerciseInfo } from '../db/exerciseInfo';
import { buildWarmups } from '../db/warmup';
import { warmupsEnabled } from '../db/warmupPrefs';
import { chatWithCoach, generateWeeklyRecap, type ChatMsg } from '../db/coachVoice';
import { logCardio } from '../db/cardioLog';
import type { CardioPrescription } from '../db/cardio';
import { getBestE1RM } from '../db/stats';
import { getWeeklyRecapData, buildRecapFallback } from '../db/recap';
import { getProgressHighlight, highlightSentence } from '../db/progressHighlight';
import type { ResumeData } from '../db/resume';
import { unitsOf, unitLabel, toDisplay, toLbs, stepSize, fmtVolume } from '../units';
import { scheduleRestAlert, cancelRestAlert } from '../notifications';
import { getWeekStats } from '../db/home';
import { Image } from 'react-native';
import type { UiPalette } from '../theme';
import { usePalette, useThemedStyles } from '../useTheme';

/**
 * 2-frame demo "animation" — the exercise photos are start/end positions,
 * so alternating them reads as a movement demo (the classic JEFIT trick).
 */
function ExerciseDemo({ urls }: { urls: string[] }) {
  const s = useThemedStyles(makeStyles);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (urls.length < 2) return;
    const id = setInterval(() => setFrame(f => (f + 1) % urls.length), 700);
    return () => clearInterval(id);
  }, [urls.length]);
  if (urls.length === 0) return null;
  return (
    <View>
      {/* Render all frames stacked; toggle opacity so both stay decoded (no flicker) */}
      {urls.map((u, i) => (
        <Image
          key={u}
          source={{ uri: u }}
          style={[
            s.infoImage,
            i > 0 && { position: 'absolute', top: 0, left: 0, right: 0 },
            { opacity: i === frame ? 1 : 0 },
          ]}
          resizeMode="cover"
        />
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface LiveSet {
  id: string;          // DB primary key (uuid) — or "wu-*" for UI-only warm-ups
  orderIndex: number;
  plannedWeight: number;
  plannedReps: number;
  actualWeight: string;
  actualReps: string;
  isDone: boolean;
  isWarmup?: boolean;  // ramp sets: not persisted, not counted in volume/progression
}

// ── Warm-up ramp: 2 light sets before heavy compounds ──
function round5(w: number) { return Math.max(0, Math.round(w / 5) * 5); }

// ── Plate math: per-side breakdown for the user's bar ──
// Bars aren't universal: 45 = men's Olympic, 33 = women's Olympic,
// 35 = older gym bars, 25/15 = technique bars. Tap the plate line to cycle.
export const BAR_WEIGHTS = [45, 35, 33, 25, 15];
const PLATES = [45, 35, 25, 10, 5, 2.5];
function plateHint(total: number, bar: number): string | null {
  if (!(total >= bar) || (total * 2) % 5 !== 0) return null;
  let perSide = (total - bar) / 2;
  const out: number[] = [];
  for (const p of PLATES) while (perSide >= p) { out.push(p); perSide -= p; }
  if (perSide > 0.01) return null;
  return out.length ? `${out.join(' + ')} per side` : 'empty bar';
}

interface LiveExercise {
  id: string;          // DB primary key for exercises_in_session row
  variationId: string; // DB primary key for the variation
  name: string;
  muscleGroup: string;
  muscleColor: string;
  repRangeMin: number;
  repRangeMax: number;
  restSeconds: number;  // per-exercise rest from the program
  movementId:  string;
  isCompound:  boolean;
  equipment:   string | null;
  isBilateral: boolean; // false = unilateral, reps count per side
  rirTarget:   string;  // e.g. 'Leave 1-2 reps in reserve'
  orderIndex:  number;  // position in program day — needed for "update program" swap
  sets: LiveSet[];
  difficultyRating: 1 | 2 | 3 | 4 | 5 | null;
  note: string;
  lastSummary: string | null;  // last performance, e.g. "135 lbs × 8, 8, 7 · Hard"
  coachNote:   string | null;  // progression reasoning
  bestE1RM:    number;         // all-time best going into today (0 = none) — PR detection
}

const DEFAULT_REST_SECONDS = 90;

// ---------------------------------------------------------------------------
// WorkoutScreen
// ---------------------------------------------------------------------------

interface Props {
  onExit: () => void;
  plan: WorkoutPlan;
  profile: UserProfile;
  targetDate?: Date;
  /** Set when recovering an interrupted workout — reuses the existing rows. */
  resume?: ResumeData;
  onOpenExercise?: (variationId: string) => void;
}

export default function WorkoutScreen({ onExit, plan, profile, targetDate, resume, onOpenExercise }: Props) {
  const C = usePalette();
  const s = useThemedStyles(makeStyles);
  useKeepAwake(); // phones lock mid-set otherwise
  // Storage is always lbs; U is what the user sees and types.
  const U = unitsOf(profile.units);
  const disp = (lbs: number) => toDisplay(lbs, U);
  const store = (v: number) => toLbs(v, U);
  const [exercises, setExercises]   = useState<LiveExercise[]>([]);
  const [sessionId, setSessionId]   = useState<string | null>(null);
  const [initialising, setInit]     = useState(true);
  const [currentExIdx, setCurrentExIdx] = useState(0);
  const [elapsed, setElapsed]           = useState(0);
  const [rest, setRest]                 = useState({ active: false, left: 0, total: DEFAULT_REST_SECONDS });
  const [showRating, setShowRating]     = useState(false);
  const [tempRating, setTempRating]     = useState<1|2|3|4|5|null>(null);
  const [tempNote, setTempNote]         = useState('');
  const [showExList, setShowExList]     = useState(false);
  const [infoVisible, setInfoVisible]       = useState(false);
  // Default bar: user's saved choice, else 33-lb women's bar for female
  // profiles, else the 45-lb men's Olympic bar. Tap the plate line to change.
  const [barWeight, setBarWeight]           = useState(profile.barWeight ?? (profile.sex === 'female' ? 33 : 45));
  const [chatVisible, setChatVisible]       = useState(false);
  const [chatMsgs, setChatMsgs]             = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput]           = useState('');
  const [chatBusy, setChatBusy]             = useState(false);
  const chatScrollRef = useRef<ScrollView>(null);
  const [prBanner, setPrBanner]             = useState<string | null>(null);
  const prTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [recapText, setRecapText]           = useState<string | null>(null); // non-null = show recap sheet
  const [showCardio, setShowCardio]         = useState(false);
  const [cardioMins, setCardioMins]         = useState('');
  const [cardioPick, setCardioPick]         = useState<CardioPrescription | null>(null);
  const [cardioSwap, setCardioSwap]         = useState(false);
  // True once the user has backed out of the cardio card. Without this the last
  // exercise is already rated, so the "Rate & finish" button hides and there is
  // no way left to complete the session.
  const [cardioDeferred, setCardioDeferred] = useState(false);
  const [wuOn, setWuOn] = useState(true);   // resolved before the plan is built
  const [swapVisible, setSwapVisible]       = useState(false);
  const [swapSuggestions, setSwapSuggestions] = useState<SwapSuggestion[]>([]);
  const [swapLoading, setSwapLoading]       = useState(false);
  const [pendingSwap, setPendingSwap]       = useState<SwapSuggestion | null>(null);
  const [scopeVisible, setScopeVisible]     = useState(false);

  const scrollRef  = useRef<ScrollView>(null);
  // Wall-clock start — survives JS timer suspension. Resumed sessions keep
  // their original start so the elapsed clock and duration stay honest.
  const startedRef = useRef(resume ? resume.startedAt.getTime() : Date.now());
  const restEndRef = useRef(0);           // wall-clock timestamp when rest ends
  const currentEx  = exercises[currentExIdx];
  const infoDrag   = useSheetDrag(() => setInfoVisible(false));
  const swapDrag   = useSheetDrag(() => setSwapVisible(false));
  const ratingDrag = useSheetDrag(() => setShowRating(false));
  const chatDrag   = useSheetDrag(() => setChatVisible(false));

  // ── Coach chat: live workout context + multi-turn conversation ─────────
  async function handleSendChat() {
    const text = chatInput.trim();
    if (!text || chatBusy) return;
    const history: ChatMsg[] = [...chatMsgs, { role: 'user', text }];
    setChatMsgs(history);
    setChatInput('');
    setChatBusy(true);
    try {
      const context = {
        session: plan.sessionName,
        currentExercise: currentEx ? {
          name: currentEx.name,
          targetReps: `${currentEx.repRangeMin}-${currentEx.repRangeMax}`,
          setsDone: currentEx.sets.filter(s2 => s2.isDone && !s2.isWarmup)
            .map(s2 => `${s2.actualWeight || s2.plannedWeight} lbs x ${s2.actualReps || s2.plannedReps}`),
          setsRemaining: currentEx.sets.filter(s2 => !s2.isDone && !s2.isWarmup).length,
          lastTime: currentEx.lastSummary,
          coachPlanNote: currentEx.coachNote,
          restSeconds: currentEx.restSeconds,
        } : null,
        remainingExercises: exercises.slice(currentExIdx + 1).map(e2 => e2.name),
        user: {
          goal: profile.goal, experience: profile.experience,
          injuries: profile.injuries || 'none reported',
          age: profile.age, sex: profile.sex,
        },
      };
      const reply = await chatWithCoach(history, context);
      setChatMsgs(prev => [...prev, {
        role: 'assistant',
        text: reply ?? 'I need an API key to chat — set one up from the home screen: flame icon, then "AI coach voice". (Or I might just be offline; try again.)',
      }]);
    } finally {
      setChatBusy(false);
      setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }

  const activeSetIdx = currentEx?.sets.findIndex(s => !s.isDone) ?? -1;

  // ── Initialise: create session + exercise rows + planned set rows in DB ──
  useEffect(() => {
    (async () => {
      try {
        // ── Resume path: rebuild from the rows already in the database ──
        if (resume) {
          setSessionId(resume.sessionId);
          const live: LiveExercise[] = [];
          for (const ex of resume.exercises) {
            live.push({
              id:          ex.exerciseInSessionId,
              variationId: ex.variationId,
              name:        ex.name,
              muscleGroup: ex.muscleGroup,
              muscleColor: ex.muscleColor,
              repRangeMin: ex.repRangeMin,
              repRangeMax: ex.repRangeMax,
              restSeconds: ex.restSeconds,
              movementId:  ex.movementId,
              isCompound:  ex.isCompound,
              equipment:   ex.equipment,
              isBilateral: ex.isBilateral,
              rirTarget:   '',
              orderIndex:  ex.orderIndex,
              difficultyRating: (ex.rating as 1|2|3|4|5|null) ?? null,
              note:        ex.note ?? '',
              lastSummary: null,
              coachNote:   null,
              bestE1RM:    await getBestE1RM(ex.variationId),
              sets: ex.sets.map(st => ({
                id:            st.id,
                orderIndex:    st.orderIndex,
                plannedWeight: st.plannedWeight,
                plannedReps:   st.plannedReps,
                actualWeight:  st.actualWeight != null ? String(st.actualWeight) : '',
                actualReps:    st.actualReps   != null ? String(st.actualReps)   : '',
                isDone:        st.actualWeight != null,
              })),
            });
          }
          setExercises(live);
          // Land on the first exercise that still has work left
          const firstUnfinished = live.findIndex(e2 => e2.sets.some(st => !st.isDone));
          setCurrentExIdx(firstUnfinished === -1 ? Math.max(0, live.length - 1) : firstUnfinished);
          setInit(false);
          return;
        }

        const dateForLabel = targetDate ?? new Date();
        const dayName = dateForLabel.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
        const sid = await createSession(`${plan.sessionName} — ${dayName}`, plan.programDayId, targetDate);
        setSessionId(sid);

        // Read the warm-up preference BEFORE building sets — reading it after
        // would build the ramp against a stale default on first launch.
        const warmOn = await warmupsEnabled();
        setWuOn(warmOn);

        const liveExercises: LiveExercise[] = [];
        for (let ei = 0; ei < plan.exercises.length; ei++) {
          const ex = plan.exercises[ei];
          const exId = await createExerciseInSession(sid, ex.variationId, ei);

          // Warm-up ramp sets live only in UI state — never persisted, so
          // history and progression see working sets only.
          const liveSets: LiveSet[] = buildWarmups(ex.plannedWeight, ex.isCompound, ei, warmOn).map((wu, wi) => ({
            id: `wu-${ei}-${wi}`,
            orderIndex: -1,
            plannedWeight: wu.weight,
            plannedReps: wu.reps,
            actualWeight: '',
            actualReps: '',
            isDone: false,
            isWarmup: true,
          }));
          for (let si = 0; si < ex.plannedSets; si++) {
            const setId = await createPlannedSet(exId, si, ex.plannedWeight, ex.plannedReps);
            liveSets.push({
              id: setId,
              orderIndex: si,
              plannedWeight: ex.plannedWeight,
              plannedReps: ex.plannedReps,
              actualWeight: '',
              actualReps: '',
              isDone: false,
            });
          }

          liveExercises.push({
            id:           exId,
            variationId:  ex.variationId,
            name:         ex.name,
            muscleGroup:  ex.muscleGroup,
            muscleColor:  ex.muscleColor,
            repRangeMin:  ex.repRangeMin,
            repRangeMax:  ex.repRangeMax,
            restSeconds:  ex.restSeconds,
            movementId:   ex.movementId,
            isCompound:   ex.isCompound,
            equipment:    ex.equipment,
            isBilateral:  ex.isBilateral,
            rirTarget:    ex.rirTarget,
            orderIndex:   ex.orderIndex,
            sets:         liveSets,
            difficultyRating: null,
            note: '',
            lastSummary:  ex.lastSummary,
            coachNote:    ex.coachNote,
            bestE1RM:     await getBestE1RM(ex.variationId),
          });
        }

        setExercises(liveExercises);
      } catch (e) {
        Alert.alert('Could not start workout', String(e));
      } finally {
        setInit(false);
      }
    })();
  }, []);

  // ── Elapsed timer ─────────────────────────────────────────────────────
  // Derived from wall-clock time, not interval ticks — setInterval is
  // suspended while the app is backgrounded, which would undercount.
  useEffect(() => {
    const id = setInterval(
      () => setElapsed(Math.floor((Date.now() - startedRef.current) / 1000)),
      1000,
    );
    return () => clearInterval(id);
  }, []);

  // ── Rest countdown (wall-clock based for the same reason) ─────────────
  useEffect(() => {
    if (!rest.active) return;
    const id = setInterval(() => {
      const left = Math.max(0, Math.ceil((restEndRef.current - Date.now()) / 1000));
      if (left <= 0) {
        Vibration.vibrate([0, 350, 100, 350]);
        setRest(r => ({ ...r, active: false, left: 0 }));
      } else {
        setRest(r => (r.left === left ? r : { ...r, left }));
      }
    }, 250);
    return () => clearInterval(id);
  }, [rest.active]);

  function startRest(seconds: number) {
    restEndRef.current = Date.now() + seconds * 1000;
    setRest({ active: true, left: seconds, total: seconds });
    // Also alert from outside the app, so the phone can go in a pocket
    scheduleRestAlert(seconds, currentEx?.name ?? 'your next set');
  }

  // ── Derived stats (warm-ups excluded) ─────────────────────────────────
  const doneSets = exercises.flatMap(ex => ex.sets).filter(s => s.isDone && !s.isWarmup);
  const totalWorkingSets = exercises.flatMap(ex => ex.sets).filter(s => !s.isWarmup).length;
  const sessionProgress = totalWorkingSets > 0 ? doneSets.length / totalWorkingSets : 0;
  const nextExercise = exercises[currentExIdx + 1] ?? null;
  const exInfo = currentEx ? getExerciseInfo(currentEx.variationId) : null;
  const activeSet = currentEx?.sets[activeSetIdx];
  // EZ-bar lifts are stored as "barbell" but EZ bars vary too much (15-25 lbs)
  // for plate math to be trustworthy — skip them.
  const isEzBar = /\bez[\s-]?/i.test(currentEx?.name ?? '');
  // Robust barbell detection: equipment tag OR the exercise name itself
  const isBarbellLift = currentEx != null && !isEzBar
    && (currentEx.equipment === 'barbell' || /\bbarbell\b/i.test(currentEx.name));
  // Weight source: active set, else the last working set (so the hint
  // survives finishing the exercise or editing earlier sets)
  const plateSourceSet = activeSet
    ?? [...(currentEx?.sets ?? [])].reverse().find(s2 => !s2.isWarmup);
  const plateWeight = plateSourceSet
    ? (parseFloat(plateSourceSet.actualWeight) || plateSourceSet.plannedWeight)
    : 0;
  // Always keep the line (and its tap target) visible for loaded barbell
  // lifts — if no exact plate combo exists at this bar weight, say so
  // instead of vanishing (which also removed the way to change bars back).
  const activePlate = isBarbellLift && plateWeight > 0
    ? (plateHint(plateWeight, barWeight) ?? 'no exact plate combo at this bar')
    : null;

  // Plate-loaded machines (hack squat, leg press, T-bar) have their own
  // starting/sled resistance — track only the plates ADDED, split per side.
  const isSledMachine = currentEx?.equipment === 'machine'
    && /hack squat|leg press|t-bar|leverage/i.test(currentEx?.name ?? '');
  const sledPlate = isSledMachine && plateWeight > 0
    ? plateHint(plateWeight, 0)
    : null;

  // Dumbbell/kettlebell pairs: weight is entered PER HAND (industry
  // convention). Single-implement moves (goblet, concentration) stay "lbs".
  const isPairedDumbbell = (currentEx?.equipment === 'dumbbell')
    && !/goblet|single|one[\s-]arm|one[\s-]leg|concentration/i.test(currentEx?.name ?? '');
  const unitText = isPairedDumbbell ? `${unitLabel(U)} each` : unitLabel(U);

  // What number goes in the weight field? Answer it where the doubt happens.
  const weightSemantics =
    isSledMachine                        ? 'Enter plates only — the machine\'s own resistance doesn\'t count'
    : isBarbellLift                      ? 'Enter bar + plates (total weight)'
    : isPairedDumbbell                   ? 'Enter the weight of one dumbbell'
    : currentEx?.equipment === 'dumbbell' ? 'Enter the dumbbell\'s weight'
    : currentEx?.equipment === 'machine' || currentEx?.equipment === 'cable'
                                         ? 'Enter the number shown on the stack'
    : currentEx?.equipment === 'bodyweight'
                                         ? 'Enter added weight only — 0 means just bodyweight'
    : null;
  const allWorkingDone = (currentEx?.sets ?? []).filter(s2 => !s2.isWarmup).length > 0
    && (currentEx?.sets ?? []).filter(s2 => !s2.isWarmup).every(s2 => s2.isDone);

  function cycleBarWeight() {
    const next = BAR_WEIGHTS[(BAR_WEIGHTS.indexOf(barWeight) + 1) % BAR_WEIGHTS.length] ?? 45;
    setBarWeight(next);
    saveBarWeight(next); // fire-and-forget persist
  }
  const totalVolume = doneSets.reduce((sum, s) =>
    sum + (parseFloat(s.actualWeight) || s.plannedWeight) * (parseInt(s.actualReps, 10) || s.plannedReps), 0);
  const totalReps = doneSets.reduce((sum, s) =>
    sum + (parseInt(s.actualReps, 10) || s.plannedReps), 0);

  // ── Local state patch helper ───────────────────────────────────────────
  function patchSet(exIdx: number, setId: string, patch: Partial<LiveSet>) {
    setExercises(prev => prev.map((ex, i) =>
      i !== exIdx ? ex : { ...ex, sets: ex.sets.map(s => s.id === setId ? { ...s, ...patch } : s) }
    ));
  }

  // ── Did It ────────────────────────────────────────────────────────────
  async function handleDidIt(setId: string) {
    const set = currentEx.sets.find(s => s.id === setId)!;
    const resolvedWeight = store(parseFloat(set.actualWeight) || disp(set.plannedWeight));
    const resolvedReps   = parseInt(set.actualReps, 10) || set.plannedReps;
    // Warm-ups don't gate the rating modal
    const allOthersDone  = currentEx.sets.every(s => s.isWarmup || s.isDone || s.id === setId);

    // Optimistic UI update first so the check appears instantly
    patchSet(currentExIdx, setId, {
      isDone: true,
      actualWeight: String(resolvedWeight),
      actualReps:   String(resolvedReps),
    });

    if (set.isWarmup) {
      // UI-only: no DB write, short rest between ramp sets
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      startRest(60);
      return;
    }

    // Persist to DB
    await completeSet(setId, resolvedWeight, resolvedReps);

    // ── PR detection: does this set beat the all-time e1RM? ──
    if (resolvedWeight > 0 && currentEx.bestE1RM > 0) {
      const e1 = resolvedWeight * (1 + Math.min(resolvedReps, 15) / 30);
      if (e1 > currentEx.bestE1RM + 0.5) {
        setExercises(prev => prev.map((ex2, i2) =>
          i2 !== currentExIdx ? ex2 : { ...ex2, bestE1RM: e1 }));
        setPrBanner(`New best! ${Math.round(disp(e1))} ${unitLabel(U)} e1RM on ${currentEx.name}`);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        if (prTimerRef.current) clearTimeout(prTimerRef.current);
        prTimerRef.current = setTimeout(() => setPrBanner(null), 3500);
      }
    }

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    // Re-editing an already-rated exercise: just save quietly — no rest
    // timer, no rating modal.
    if (currentEx.difficultyRating != null) return;

    startRest(currentEx.restSeconds || DEFAULT_REST_SECONDS);

    if (allOthersDone) {
      setTempRating(null);
      setTempNote('');
      setShowRating(true);
    }
  }

  // ── Undo a completed set (tap the ✓) so it can be re-edited ────────────
  function handleUndoSet(setId: string) {
    patchSet(currentExIdx, setId, { isDone: false });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  // ── Add set ───────────────────────────────────────────────────────────
  async function handleAddSet() {
    const last = currentEx.sets[currentEx.sets.length - 1];
    const plannedWeight = last?.plannedWeight ?? 0;
    const plannedReps   = last?.plannedReps   ?? 10;
    const orderIndex    = currentEx.sets.length;

    const setId = await insertExtraSet(currentEx.id, orderIndex, plannedWeight, plannedReps);

    setExercises(prev => prev.map((ex, i) => i !== currentExIdx ? ex : {
      ...ex,
      sets: [...ex.sets, {
        id: setId,
        orderIndex,
        plannedWeight,
        plannedReps,
        actualWeight: '',
        actualReps: '',
        isDone: false,
      }],
    }));
  }

  // ── Remove set ────────────────────────────────────────────────────────
  async function handleRemoveSet(setId: string) {
    if (!setId.startsWith('wu-')) await deleteSet(setId); // warm-ups are UI-only
    setExercises(prev => prev.map((ex, i) => i !== currentExIdx ? ex : {
      ...ex,
      sets: ex.sets.filter(s => s.id !== setId)
        .map((s, idx) => s.isWarmup ? s : { ...s, orderIndex: idx }),
    }));
  }

  // ── Rating confirm ────────────────────────────────────────────────────
  async function handleConfirmRating() {
    if (!tempRating) return;

    // Persist rating + note
    await saveExerciseRating(currentEx.id, tempRating, tempNote);

    setExercises(prev => prev.map((ex, i) =>
      i !== currentExIdx ? ex : { ...ex, difficultyRating: tempRating, note: tempNote }
    ));
    setShowRating(false);

    if (currentExIdx < exercises.length - 1) {
      setCurrentExIdx(i => i + 1);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    } else if (plan.cardio) {
      // Cardio comes AFTER the lift, never before — see db/cardio.ts.
      setCardioMins(String(plan.cardio.minutes));
      setCardioPick(plan.cardio);   // coach's pick until the user changes it
      setShowCardio(true);
    } else {
      await finishWorkout();
    }
  }

  /**
   * Close out the session. Split from the rating handler so the cardio card
   * can sit between the last set and the save without duplicating any of it.
   */
  async function finishWorkout() {
    {
      if (sessionId) {
        await pruneUndoneSets(sessionId);
        await completeSession(sessionId, resolveCompletedAt());
      }

      // Did this session complete the training week? → coach's weekly recap
      try {
        const stats = await getWeekStats();
        if (profile.daysPerWeek && stats.doneThisWeek === profile.daysPerWeek) {
          const data = await getWeeklyRecapData();
          const progressNote = highlightSentence(await getProgressHighlight());
          // Where the rotation picks up, so the recap ends pointing forward
          // rather than just totting up what already happened.
          const nextUp = profile.activeProgramId
            ? (await getNextSession(profile.activeProgramId))?.sessionName ?? null
            : null;
          const fallback = buildRecapFallback(data, profile.daysPerWeek, progressNote, nextUp);
          setRecapText(fallback); // show immediately
          generateWeeklyRecap({
            ...data,
            targetDays: profile.daysPerWeek,
            goal: profile.goal,
            streakWeeks: stats.streakWeeks,
          }, fallback).then(text => setRecapText(text));
          return;
        }
      } catch { /* recap is a bonus — never block finishing */ }

      Alert.alert(
        'Workout saved ✓',
        `${doneSets.length} sets · ${fmtVolume(totalVolume, U)} · ${formatTime(elapsed)}`,
        [{ text: 'Done', onPress: onExit }],
      );
    }
  }

  // ── Swap ─────────────────────────────────────────────────────────────────
  async function handleSwapTap() {
    if (!currentEx) return;
    setSwapSuggestions([]);
    setSwapLoading(true);
    setSwapVisible(true);
    try {
      const suggestions = await getSuggestedSwaps(
        currentEx.movementId,
        currentEx.variationId,
        profile.equipment,
        profile.experience,
        profile.equipmentItems,
        profile.injuries,
        exercises.map(e => e.variationId),
      );
      setSwapSuggestions(suggestions);
    } finally {
      setSwapLoading(false);
    }
  }

  function handleSelectSuggestion(suggestion: SwapSuggestion) {
    setPendingSwap(suggestion);
    setSwapVisible(false);
    setScopeVisible(true);
  }

  async function executeSwap(scope: 'today' | 'program') {
    if (!pendingSwap || !sessionId || !currentEx) return;
    setScopeVisible(false);

    const [newRepMin, newRepMax] = calcSwapRepRange(
      currentEx.isCompound,
      pendingSwap.isCompound,
      currentEx.repRangeMin,
      currentEx.repRangeMax,
      profile.goal,
    );
    const newWeight = await getLastWeightForVariation(pendingSwap.variationId);

    // Rest and set count must move with the exercise. Without this a leg
    // extension kept the barbell squat's 150-second rest, and the reverse left
    // a heavy compound resting 75 seconds.
    const { restSeconds: newRest, sets: newSets } = calcSwapRestAndSets(
      pendingSwap.isCompound,
      currentEx.sets.filter(s2 => !s2.isWarmup).length,
      currentEx.isCompound,
      profile.goal,
      profile.age ?? null,
      profile.sessionMinutes ?? null,
    );

    await applySessionSwap(currentEx.id, currentEx.variationId, pendingSwap.variationId, newRepMin, newWeight);

    if (scope === 'program') {
      await applyProgramSwap(plan.programDayId, currentEx.orderIndex, pendingSwap.variationId, newRepMin, newRepMax, newRest, newSets);
    }

    // Update live state — including restSeconds, or the timer keeps counting
    // the old exercise's rest for the remainder of the session.
    setExercises(prev => prev.map((ex, i) => {
      if (i !== currentExIdx) return ex;
      return {
        ...ex,
        variationId: pendingSwap.variationId,
        name:        pendingSwap.name,
        muscleGroup: pendingSwap.muscleGroup,
        muscleColor: pendingSwap.muscleColor,
        repRangeMin: newRepMin,
        repRangeMax: newRepMax,
        movementId:  pendingSwap.movementId,
        isCompound:  pendingSwap.isCompound,
        equipment:   pendingSwap.equipLabel.toLowerCase(),
        isBilateral: true, // unknown for swaps — hide the per-side hint
        rirTarget:   ex.rirTarget,
        lastSummary: newWeight > 0 ? `${newWeight} lbs (most recent)` : null,
        coachNote:   null,
        sets: [
          // rebuild warm-ups for the new exercise/weight; keep working sets
          ...buildWarmups(newWeight, pendingSwap.isCompound).map((wu, wi) => ({
            id: `wu-swap-${Date.now()}-${wi}`,
            orderIndex: -1,
            plannedWeight: wu.weight,
            plannedReps: wu.reps,
            actualWeight: '',
            actualReps: '',
            isDone: false,
            isWarmup: true,
          })),
          ...ex.sets.filter(s => !s.isWarmup)
            .map(s => s.isDone ? s : { ...s, plannedReps: newRepMin, plannedWeight: newWeight }),
        ],
      };
    }));
    setPendingSwap(null);
  }

  // ── Completion timestamp ──────────────────────────────────────────────
  // Backfilled sessions started at noon of a past day; completing them "now"
  // would show a multi-day duration in history. Anchor to start + elapsed.
  function resolveCompletedAt(): Date | undefined {
    if (!targetDate) return undefined;
    const elapsedMs = Date.now() - startedRef.current;
    return new Date(targetDate.getTime() + elapsedMs);
  }

  // ── Exit (mid-session) ────────────────────────────────────────────────
  function handleExit() {
    const completedCount = exercises.flatMap(ex => ex.sets).filter(s => s.isDone).length;

    Alert.alert(
      'Exit workout?',
      completedCount > 0
        ? `You've completed ${completedCount} set${completedCount !== 1 ? 's' : ''}. What would you like to do?`
        : 'You haven\'t logged any sets yet.',
      [
        { text: 'Keep going', style: 'cancel' },
        ...(completedCount > 0 ? [{
          text: 'Save progress',
          onPress: async () => {
            if (sessionId) {
              await pruneUndoneSets(sessionId);
              await completeSession(sessionId, resolveCompletedAt());
            }
            onExit();
          },
        }] : []),
        {
          text: 'Discard workout',
          style: 'destructive' as const,
          onPress: async () => {
            if (sessionId) await discardSession(sessionId);
            onExit();
          },
        },
      ],
    );
  }

  // ── Loading state ─────────────────────────────────────────────────────
  if (initialising) {
    return (
      <SafeAreaView style={s.root}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: C.DIM, fontSize: 14 }}>Starting workout…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!currentEx) return null;

  return (
    <SafeAreaView style={s.root}>
      {/* ── Header ── */}
      <View style={s.header}>
        <TouchableOpacity onPress={handleExit} style={s.headerBtn} hitSlop={HIT}>
          <Ionicons name="close" size={22} color={C.DIM} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>EXERCISE {currentExIdx + 1} / {exercises.length}</Text>
        <TouchableOpacity onPress={() => setShowExList(true)} style={s.headerBtn} hitSlop={HIT}>
          <Ionicons name="list" size={22} color={C.DIM} />
        </TouchableOpacity>
      </View>

      {/* ── Cardio, on the last exercise only ────────────────────────────────
          This used to sit here for the whole session, which turned out to be
          noise — you cannot act on it until the lifting is done. It now appears
          when it is actually imminent. To check earlier, it is listed in the
          exercise list (the ☰ icon). Plain text, not a button: the only place
          you can change it is the card that follows. */}
      {plan.cardio && currentExIdx === exercises.length - 1 && (
        <View style={s.cardioStrip}>
          <Ionicons name="pulse" size={14} color={C.GREEN} />
          <Text style={s.cardioStripText}>
            After this: {(cardioPick ?? plan.cardio).minutes} min {(cardioPick ?? plan.cardio).label.toLowerCase()}
          </Text>
        </View>
      )}

      {/* ── Session progress bar ── */}
      <View style={s.progressTrack}>
        <View style={[s.progressFill, { width: `${Math.round(sessionProgress * 100)}%` as any }]} />
      </View>

      {/* ── Stats bar ── */}
      <View style={s.statsBar}>
        <StatChip label="TIME"   value={formatTime(elapsed)} />
        <View style={s.statDiv} />
        <StatChip label="VOLUME" value={fmtVolume(totalVolume, U)} />
        <View style={s.statDiv} />
        <StatChip label="REPS"   value={String(totalReps)} />
      </View>

      {/* ── Scrollable body ── */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          ref={scrollRef}
          style={s.scroll}
          contentContainerStyle={s.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={s.exCard}>
            <View style={s.exCardTop}>
              {/* Deliberately NOT a link to exercise history. This screen calls
                  createSession() on mount with no guard, so unmounting mid-workout
                  and returning would start a second session and orphan the sets
                  already logged. The previous-session summary below covers the
                  in-workout need; full history lives in Progress and the Library. */}
              <Text style={s.exName}>{currentEx.name}</Text>
              <View style={s.exCardTopRight}>
                <View style={[s.muscleChip, { backgroundColor: currentEx.muscleColor + '28' }]}>
                  <Text style={[s.muscleChipText, { color: currentEx.muscleColor }]}>
                    {currentEx.muscleGroup}
                  </Text>
                </View>
                {exInfo && (
                  <TouchableOpacity onPress={() => setInfoVisible(true)} hitSlop={HIT} style={s.swapIconBtn}>
                    <Ionicons name="information-circle-outline" size={20} color={C.DIM} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={handleSwapTap} hitSlop={HIT} style={s.swapIconBtn}>
                  <Ionicons name="swap-horizontal" size={20} color={C.DIM} />
                </TouchableOpacity>
              </View>
            </View>
            <Text style={s.prLine}>
              {currentEx.lastSummary
                ? `Last time: ${currentEx.lastSummary}`
                : 'First time — set your baseline weight'}
            </Text>
            {currentEx.coachNote && (
              <Text style={s.coachNote}>Coach: {currentEx.coachNote}</Text>
            )}
            {currentEx.rirTarget ? (
              <Text style={s.rirLine}>{currentEx.rirTarget}</Text>
            ) : null}
            {activePlate && (
              <TouchableOpacity onPress={cycleBarWeight} activeOpacity={0.6}>
                <Text style={s.plateLine}>
                  Plates ({barWeight} lb bar): {activePlate}
                  <Text style={s.plateHintTap}>  · tap if your bar differs</Text>
                </Text>
              </TouchableOpacity>
            )}
            {sledPlate && (
              <Text style={s.plateLine}>
                Plates to load: {sledPlate}
                <Text style={s.plateHintTap}>  · on top of the machine's own resistance</Text>
              </Text>
            )}
          </View>

          <View style={s.colHeaders}>
            <Text style={[s.colHeader, { width: 30 }]}>SET</Text>
            <Text style={[s.colHeader, { flex: 1 }]}>WEIGHT</Text>
            <Text style={[s.colHeader, { width: 14 }]}> </Text>
            <View style={{ width: 60, alignItems: 'center' }}>
              <Text style={s.colHeader}>REPS</Text>
              <Text style={s.repRange}>
                {currentEx.repRangeMin}–{currentEx.repRangeMax}{!currentEx.isBilateral ? ' /side' : ''}
              </Text>
            </View>
            <View style={{ width: 86 }} />
          </View>

          {weightSemantics && (
            <Text style={s.weightHint}>{weightSemantics}</Text>
          )}

          {currentEx.sets.map((set, idx) => {
            const workingNumber = currentEx.sets.slice(0, idx + 1).filter(x => !x.isWarmup).length;
            return (
              <SetRow
                key={set.id}
                setNumber={workingNumber}
                isWarmup={set.isWarmup}
                unitLabel={unitText}
                step={stepSize(U)}
                plannedWeight={disp(set.plannedWeight)}
                plannedReps={set.plannedReps}
                actualWeight={set.actualWeight}
                actualReps={set.actualReps}
                isDone={set.isDone}
                isActive={idx === activeSetIdx}
                onWeightChange={v => patchSet(currentExIdx, set.id, { actualWeight: v })}
                onRepsChange={v   => patchSet(currentExIdx, set.id, { actualReps: v })}
                onDidIt={() => handleDidIt(set.id)}
                onUndo={set.isDone && !set.isWarmup ? () => handleUndoSet(set.id) : undefined}
                onRemove={!set.isDone && (set.isWarmup || idx > activeSetIdx) ? () => handleRemoveSet(set.id) : undefined}
              />
            );
          })}

          <TouchableOpacity style={s.addSetBtn} onPress={handleAddSet}>
            <Text style={s.addSetText}>+ Add Set</Text>
          </TouchableOpacity>

          {/* Reopen the rating sheet after dismissing it to edit sets */}
          {allWorkingDone && currentEx.difficultyRating == null && !showRating && (
            <TouchableOpacity style={s.rateBtn} onPress={() => { setTempRating(null); setTempNote(''); setShowRating(true); }}>
              <Text style={s.rateBtnText}>
                {currentExIdx < exercises.length - 1 ? 'Rate & continue →' : 'Rate & finish workout'}
              </Text>
            </TouchableOpacity>
          )}

          {/* The last exercise is rated but the session is still open — because
              the user backed out of the cardio card. Give them the way back. */}
          {cardioDeferred && currentExIdx === exercises.length - 1
            && currentEx.difficultyRating != null && !showCardio && (
            <TouchableOpacity
              style={s.rateBtn}
              onPress={() => {
                if (plan.cardio) {
                  if (!cardioPick) setCardioPick(plan.cardio);
                  setShowCardio(true);
                } else {
                  finishWorkout();
                }
              }}
            >
              <Text style={s.rateBtnText}>Finish workout</Text>
            </TouchableOpacity>
          )}

          <View style={{ height: 160 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── PR banner ── */}
      {prBanner && (
        <View style={s.prBanner}>
          <Ionicons name="trophy" size={16} color="#15181A" style={{ marginRight: 8 }} />
          <Text style={s.prBannerText}>{prBanner}</Text>
        </View>
      )}

      {/* ── Coach chat bubble ── */}
      <TouchableOpacity
        style={[s.chatBubble, rest.active && { bottom: 150 }]}
        onPress={() => setChatVisible(true)}
        activeOpacity={0.85}
      >
        <Ionicons name="flame" size={24} color="#15181A" />
      </TouchableOpacity>

      {/* ── Rest timer ── */}
      {rest.active && (
        <RestTimerBar
          secondsLeft={rest.left}
          totalSeconds={rest.total}
          onSkip={() => { cancelRestAlert(); setRest(r => ({ ...r, active: false })); }}
          onSubFifteen={() => {
            restEndRef.current = Math.max(Date.now() + 1000, restEndRef.current - 15_000);
            const left = Math.max(1, Math.round((restEndRef.current - Date.now()) / 1000));
            scheduleRestAlert(left, currentEx?.name ?? 'your next set');
            setRest(r => ({ ...r, left }));
          }}
          onAddThirty={() => {
            restEndRef.current += 30_000;
            scheduleRestAlert(Math.max(1, Math.round((restEndRef.current - Date.now()) / 1000)), currentEx?.name ?? 'your next set');
            setRest(r => ({ ...r, left: r.left + 30, total: r.total + 30 }));
          }}
        />
      )}

      {/* ── End-of-exercise rating modal (dismissible — swipe down or tap
           outside to go back and edit sets) ── */}
      <Modal visible={showRating} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setShowRating(false)}>
        {/* KeyboardAvoidingView lifts the sheet above the keyboard when note is focused */}
        <KeyboardAvoidingView
          style={s.modalBack}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setShowRating(false)} />

          <Animated.View style={[s.modalCard, { transform: [{ translateY: ratingDrag.translateY }] }]}>
            <View {...ratingDrag.panHandlers} style={s.dragZone}>
              <View style={s.swapHandle} />
              <Text style={s.modalTitle}>{currentEx.name}</Text>
            </View>
            <Text style={s.modalSub}>HOW MANY REPS DID YOU HAVE LEFT?</Text>

            <View style={s.ratingRow}>
              {RATING_LABELS.map(({ value, label, rir }) => (
                <TouchableOpacity
                  key={value}
                  style={[s.ratingBtn, tempRating === value && s.ratingBtnOn]}
                  onPress={() => setTempRating(value as 1|2|3|4|5)}
                >
                  <Text style={[s.ratingNum, tempRating === value && s.ratingNumOn]}>{value}</Text>
                  <Text style={[s.ratingLabel, tempRating === value && s.ratingLabelOn]}>{label}</Text>
                  <Text style={[s.ratingRir, tempRating === value && s.ratingLabelOn]}>{rir}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={s.modalSub}>NOTE (OPTIONAL)</Text>
            <TextInput
              style={s.noteInput}
              placeholder="e.g. shoulder felt tight on set 3…"
              placeholderTextColor="#444"
              value={tempNote}
              onChangeText={setTempNote}
              multiline
              maxLength={250}
              scrollEnabled
            />

            <TouchableOpacity
              style={[s.nextBtn, !tempRating && s.nextBtnOff]}
              onPress={handleConfirmRating}
              disabled={!tempRating}
            >
              <Text style={s.nextBtnText}>
                {currentExIdx < exercises.length - 1 ? 'Next Exercise →' : 'Finish Workout'}
              </Text>
            </TouchableOpacity>
            {nextExercise ? (
              <Text style={s.upNextText}>Up next: {nextExercise.name}</Text>
            ) : plan.cardio ? (
              <Text style={s.upNextText}>
                Up next: {plan.cardio.minutes} min {plan.cardio.label.toLowerCase()}
              </Text>
            ) : null}
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ── Exercise list modal ── */}
      <Modal visible={showExList} transparent animationType="fade" statusBarTranslucent>
        <TouchableOpacity style={s.modalBack} activeOpacity={1} onPress={() => setShowExList(false)}>
          <View style={s.exListCard}>
            <Text style={s.exListTitle}>EXERCISES</Text>
            <ScrollView style={s.exListScroll} bounces={false}>
              {exercises.map((ex, idx) => {
                const done = ex.sets.filter(s => s.isDone && !s.isWarmup).length;
                const total = ex.sets.filter(s => !s.isWarmup).length;
                const isCurrent = idx === currentExIdx;
                return (
                  <TouchableOpacity
                    key={ex.id}
                    style={[s.exListRow, isCurrent && s.exListRowCurrent]}
                    onPress={() => { setCurrentExIdx(idx); setShowExList(false); }}
                  >
                    <View style={[s.exListDot, { backgroundColor: ex.muscleColor }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={[s.exListName, isCurrent && s.exListNameCurrent]}>{ex.name}</Text>
                      <Text style={s.exListProgress}>{done}/{total} sets</Text>
                    </View>
                    {done === total && <Text style={s.exListCheck}>✓</Text>}
                  </TouchableOpacity>
                );
              })}
              {plan.cardio && (
                <View style={[s.exListRow, { opacity: 0.75 }]}>
                  <View style={[s.exListDot, { backgroundColor: C.GREEN }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.exListName}>{plan.cardio.label}</Text>
                    <Text style={s.exListProgress}>{plan.cardio.minutes} min · after your lifts</Text>
                  </View>
                </View>
              )}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ── Weekly recap (shown when this session completes the week) ── */}
      <Modal visible={recapText != null} transparent animationType="slide" statusBarTranslucent>
        <View style={s.scopeBg}>
          <View style={s.recapCard}>
            <View style={s.recapHeader}>
              <Ionicons name="flame" size={26} color={C.GREEN} />
              <Text style={s.recapTitle}>Week complete</Text>
            </View>
            <Text style={s.recapSession}>
              Today: {doneSets.length} sets · {fmtVolume(totalVolume, U)} · {formatTime(elapsed)}
            </Text>
            <Text style={s.recapBody}>{recapText}</Text>
            <TouchableOpacity style={s.recapBtn} onPress={onExit} activeOpacity={0.85}>
              <Text style={s.recapBtnText}>Done for the week</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── Cardio finisher ──────────────────────────────────────────────────
          ONE modal with two faces. React Native cannot reliably present a
          second Modal on top of a visible one — it silently renders nothing,
          which is exactly what "Do something else" used to do. So the picker
          is a state of this modal, not a sibling of it. */}
      <Modal visible={showCardio} transparent animationType="slide" statusBarTranslucent
             onRequestClose={() => {
               if (cardioSwap) { setCardioSwap(false); return; }  // back out of the picker first
               // Dismissing must NOT complete the session — same as the X.
               setShowCardio(false);
               setCardioDeferred(true);
             }}>
        <View style={s.scopeBg}>
          <View style={s.recapCard}>
            {cardioSwap ? (
              /* ── Face 2: pick something else ── */
              <>
                <View style={s.recapHeader}>
                  <Ionicons name="swap-horizontal" size={24} color={C.GREEN} />
                  <Text style={s.recapTitle}>Pick your cardio</Text>
                </View>
                <Text style={s.cardioWhy}>Ranked for today. Your call.</Text>

                <ScrollView style={{ maxHeight: 320, marginTop: 16 }}>
                  {plan.cardioAlts.map(opt => {
                    const active = opt.modalityId === cardioPick?.modalityId;
                    return (
                      <TouchableOpacity
                        key={opt.modalityId}
                        style={[s.cardioOpt, active && s.cardioOptActive]}
                        activeOpacity={0.7}
                        onPress={() => {
                          setCardioPick({
                            modalityId: opt.modalityId,
                            label:      opt.label,
                            minutes:    opt.minutes,
                            intensity:  plan.cardio?.intensity ?? 'easy',
                            rationale:  opt.note,
                            weeklyNote: plan.cardio?.weeklyNote ?? null,
                          });
                          setCardioMins(String(opt.minutes));
                          setCardioSwap(false);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={s.cardioOptLabel}>{opt.label}</Text>
                          <Text style={s.cardioOptNote}>{opt.note}</Text>
                        </View>
                        {active && <Ionicons name="checkmark-circle" size={20} color={C.GREEN} />}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <TouchableOpacity style={s.cardioSkip} onPress={() => setCardioSwap(false)} activeOpacity={0.7}>
                  <Text style={s.cardioSkipText}>Back</Text>
                </TouchableOpacity>
              </>
            ) : (
              /* ── Face 1: the coach's prescription ── */
              <>
                <View style={s.recapHeader}>
                  <Ionicons name="pulse" size={26} color={C.GREEN} />
                  <Text style={[s.recapTitle, { flex: 1 }]}>Finish with cardio</Text>
                  {/* Escape hatch. The session is NOT completed — the user goes
                      back to their sets (e.g. to fix the last exercise) and
                      finishes via the button that appears there. */}
                  <TouchableOpacity
                    onPress={() => { setShowCardio(false); setCardioDeferred(true); }}
                    hitSlop={HIT}
                  >
                    <Ionicons name="close" size={22} color={C.DIM} />
                  </TouchableOpacity>
                </View>

                <Text style={s.cardioRx}>
                  {cardioPick?.minutes} min · {cardioPick?.label}
                </Text>
                <Text style={s.cardioWhy}>{cardioPick?.rationale}</Text>
                {cardioPick?.weeklyNote && (
                  <Text style={s.cardioWeekly}>{cardioPick.weeklyNote}</Text>
                )}

                {plan.cardioAlts.length > 1 && (
                  <TouchableOpacity style={s.cardioChange} onPress={() => setCardioSwap(true)} activeOpacity={0.7}>
                    <Ionicons name="swap-horizontal" size={15} color={C.GREEN} />
                    <Text style={s.cardioChangeText}>
                      Do something else ({plan.cardioAlts.length - 1} other options)
                    </Text>
                  </TouchableOpacity>
                )}

                <Text style={s.cardioLabel}>MINUTES YOU ACTUALLY DID</Text>
                <TextInput
                  style={s.cardioInput}
                  value={cardioMins}
                  onChangeText={setCardioMins}
                  keyboardType="number-pad"
                  selectTextOnFocus
                  placeholder={String(cardioPick?.minutes ?? '')}
                  placeholderTextColor={C.DIM}
                />

                <TouchableOpacity
                  style={s.recapBtn}
                  activeOpacity={0.85}
                  onPress={async () => {
                    const mins = parseInt(cardioMins, 10);
                    if (sessionId && cardioPick) {
                      // source tells the coach whether this was its idea or
                      // yours — repeated user picks become a learned preference.
                      const source = cardioPick.modalityId === plan.cardio?.modalityId ? 'coach' : 'user';
                      await logCardio(sessionId, cardioPick, Number.isFinite(mins) ? mins : null, null, source);
                    }
                    setShowCardio(false);
                    await finishWorkout();
                  }}
                >
                  <Text style={s.recapBtnText}>Log it &amp; finish</Text>
                </TouchableOpacity>

                {/* Skipping is first-class — an unlogged block is still recorded
                    as prescribed-but-not-done, which is honest. */}
                <TouchableOpacity
                  style={s.cardioSkip}
                  activeOpacity={0.7}
                  onPress={async () => {
                    if (sessionId && cardioPick) {
                      const source = cardioPick.modalityId === plan.cardio?.modalityId ? 'coach' : 'user';
                      await logCardio(sessionId, cardioPick, null, null, source);
                    }
                    setShowCardio(false);
                    await finishWorkout();
                  }}
                >
                  <Text style={s.cardioSkipText}>Skip cardio today</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* ── Coach chat sheet ── */}
      <Modal visible={chatVisible} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setChatVisible(false)}>
        <KeyboardAvoidingView style={s.swapBg} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Animated.View style={[s.swapSheet, { maxHeight: '80%', minHeight: 320 }, { transform: [{ translateY: chatDrag.translateY }] }]}>
            <View {...chatDrag.panHandlers} style={s.dragZone}>
              <View style={s.swapHandle} />
              <Text style={s.swapTitle}>Ask your coach</Text>
              <Text style={s.swapSub}>Knows today's plan and what you've lifted so far</Text>
            </View>
            <ScrollView
              ref={chatScrollRef}
              style={s.chatScroll}
              contentContainerStyle={{ paddingBottom: 8 }}
              keyboardShouldPersistTaps="handled"
            >
              {chatMsgs.length === 0 && (
                <Text style={s.chatEmpty}>
                  Ask anything mid-workout: "should I push the last set?", "my elbow feels off on these", "what can I superset this with?"
                </Text>
              )}
              {chatMsgs.map((m, i) => (
                <View key={i} style={[s.chatMsg, m.role === 'user' ? s.chatMsgUser : s.chatMsgCoach]}>
                  <Text style={m.role === 'user' ? s.chatMsgUserText : s.chatMsgCoachText}>{m.text}</Text>
                </View>
              ))}
              {chatBusy && <Text style={s.chatTyping}>Coach is thinking…</Text>}
            </ScrollView>
            <View style={s.chatInputRow}>
              <TextInput
                style={s.chatInput}
                value={chatInput}
                onChangeText={setChatInput}
                placeholder="Ask your coach…"
                placeholderTextColor="#555"
                multiline
                maxLength={400}
              />
              <TouchableOpacity
                style={[s.chatSendBtn, (!chatInput.trim() || chatBusy) && { opacity: 0.35 }]}
                onPress={handleSendChat}
                disabled={!chatInput.trim() || chatBusy}
              >
                <Ionicons name="arrow-up" size={20} color="#15181A" />
              </TouchableOpacity>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ── Exercise info modal ── */}
      <Modal visible={infoVisible} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setInfoVisible(false)}>
        <View style={s.swapBg}>
          <Animated.View style={[s.swapSheet, { maxHeight: '85%' }, { transform: [{ translateY: infoDrag.translateY }] }]}>
            <View {...infoDrag.panHandlers} style={s.dragZone}>
              <View style={s.swapHandle} />
              <Text style={s.swapTitle}>{exInfo?.name ?? currentEx.name}</Text>
              {exInfo?.level ? (
                <Text style={s.swapSub}>{exInfo.level.toUpperCase()} · {currentEx.muscleGroup}</Text>
              ) : null}
            </View>
            <ScrollView style={s.infoScroll} bounces={false} showsVerticalScrollIndicator={false}>
              {infoVisible && exInfo && <ExerciseDemo urls={exInfo.imageUrls} />}
              <TouchableOpacity
                style={s.videoBtn}
                onPress={() => Linking.openURL(
                  `https://www.youtube.com/results?search_query=${encodeURIComponent(videoSearchQuery(exInfo?.name ?? currentEx.name))}`
                )}
                activeOpacity={0.8}
              >
                <Ionicons name="logo-youtube" size={16} color="#FF5F52" style={{ marginRight: 8 }} />
                <Text style={s.videoBtnText}>Watch form video on YouTube</Text>
              </TouchableOpacity>
              {exInfo?.instructions.map((step, i) => (
                <View key={i} style={s.infoStepRow}>
                  <Text style={s.infoStepNum}>{i + 1}</Text>
                  <Text style={s.infoStepText}>{step}</Text>
                </View>
              ))}
              <View style={{ height: 12 }} />
            </ScrollView>
            <TouchableOpacity style={s.swapCancelBtn} onPress={() => setInfoVisible(false)}>
              <Text style={s.swapCancelText}>Close</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </Modal>

      {/* ── Swap suggestions modal ── */}
      <Modal visible={swapVisible} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setSwapVisible(false)}>
        <View style={s.swapBg}>
          <Animated.View style={[s.swapSheet, { transform: [{ translateY: swapDrag.translateY }] }]}>
            <View {...swapDrag.panHandlers} style={s.dragZone}>
              <View style={s.swapHandle} />
              <Text style={s.swapTitle}>Swap exercise</Text>
              {currentEx && (
                <Text style={s.swapSub}>Same muscle · {currentEx.muscleGroup}</Text>
              )}
            </View>

            {swapLoading ? (
              <ActivityIndicator color={C.GREEN} style={{ marginVertical: 32 }} />
            ) : (
              <ScrollView style={s.swapList} bounces={false} showsVerticalScrollIndicator={false}>
                {swapSuggestions.length === 0 && (
                  <Text style={s.swapEmpty}>No alternatives found for your equipment.</Text>
                )}
                {swapSuggestions.map(sug => (
                  <TouchableOpacity
                    key={sug.variationId}
                    style={s.swapRow}
                    onPress={() => handleSelectSuggestion(sug)}
                    activeOpacity={0.7}
                  >
                    <View style={[s.swapDot, { backgroundColor: sug.muscleColor }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.swapRowName}>{sug.name}</Text>
                      <Text style={s.swapRowMeta}>{sug.muscleGroup} · {sug.equipLabel}</Text>
                    </View>
                    <Text style={s.swapRowArrow}>›</Text>
                  </TouchableOpacity>
                ))}
                <View style={{ height: 8 }} />
              </ScrollView>
            )}

            <TouchableOpacity style={s.swapCancelBtn} onPress={() => setSwapVisible(false)}>
              <Text style={s.swapCancelText}>Cancel</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </Modal>

      {/* ── Swap scope modal ── */}
      <Modal visible={scopeVisible} transparent animationType="fade" statusBarTranslucent>
        <View style={s.scopeBg}>
          <View style={s.scopeCard}>
            <Text style={s.scopeTitle}>Apply swap</Text>
            {pendingSwap && currentEx && (
              <Text style={s.scopeSub}>
                {currentEx.name} → {pendingSwap.name}
              </Text>
            )}

            <TouchableOpacity style={s.scopeBtn} onPress={() => executeSwap('today')} activeOpacity={0.8}>
              <Text style={s.scopeBtnTitle}>Just for today</Text>
              <Text style={s.scopeBtnDesc}>Original exercise returns next session</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[s.scopeBtn, s.scopeBtnPrimary]} onPress={() => executeSwap('program')} activeOpacity={0.8}>
              <Text style={[s.scopeBtnTitle, s.scopeBtnTitlePrimary]}>Update my program</Text>
              <Text style={[s.scopeBtnDesc, s.scopeBtnDescPrimary]}>Replaces this slot going forward</Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.swapCancelBtn} onPress={() => { setScopeVisible(false); setPendingSwap(null); }}>
              <Text style={s.swapCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// StatChip
// ---------------------------------------------------------------------------

function StatChip({ label, value }: { label: string; value: string }) {
  const s = useThemedStyles(makeStyles);
  return (
    <View style={s.statChip}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={s.statValue}>{value}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const HIT = { top: 12, bottom: 12, left: 12, right: 12 };

// Five taps, but each maps to reps-in-reserve — the measure the research uses.
// Wording stays plain so it's answerable in two seconds between sets.
const RATING_LABELS = [
  { value: 1, label: 'Easy',  rir: '5+ left' },
  { value: 2, label: 'Light', rir: '4 left'  },
  { value: 3, label: 'Solid', rir: '3 left'  },
  { value: 4, label: 'Hard',  rir: '1-2 left'},
  { value: 5, label: 'Max',   rir: 'nothing' },
];

function formatTime(s: number) {
  return `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------


const makeStyles = (C: UiPalette) => StyleSheet.create({
  root: { flex: 1, backgroundColor: C.BG },

  header:        { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.BORDER },
  headerBtn:     { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerBtnText: { color: C.DIM, fontSize: 18 },
  headerTitle:   { flex: 1, textAlign: 'center', color: C.TEXT, fontSize: 12, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 2 },

  progressTrack: { height: 3, backgroundColor: C.BORDER },
  progressFill:  { height: 3, backgroundColor: C.GREEN, borderRadius: 2 },
  upNextText:    { color: C.DIM, fontSize: 12, textAlign: 'center', marginTop: 12 },

  // PR banner
  prBanner:     { position: 'absolute', top: 110, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', backgroundColor: C.GREEN, borderRadius: 24, paddingHorizontal: 18, paddingVertical: 10, elevation: 10, shadowColor: C.ON_ACCENT, shadowOpacity: 0.5, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, zIndex: 20 },
  prBannerText: { color: C.INPUT, fontSize: 14, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },

  // Weekly recap
  recapCard:    { backgroundColor: C.MODAL, borderRadius: 22, padding: 24, width: '100%', borderWidth: 1, borderColor: C.GREEN + '44' },
  recapHeader:  { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  recapTitle:   { color: C.TEXT, fontSize: 22, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },
  recapSession: { color: C.DIM, fontSize: 13, marginBottom: 16 },
  recapBody:    { color: C.BODY, fontSize: 15, lineHeight: 23, marginBottom: 22 },
  recapBtn:     { backgroundColor: C.GREEN, borderRadius: 12, paddingVertical: 15, alignItems: 'center' },
  recapBtnText: { color: C.INPUT, fontSize: 16, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },

  // Coach chat
  chatBubble:    { position: 'absolute', right: 16, bottom: 28, width: 52, height: 52, borderRadius: 26, backgroundColor: C.GREEN, alignItems: 'center', justifyContent: 'center', elevation: 8, shadowColor: C.ON_ACCENT, shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  chatScroll:    { paddingHorizontal: 20, marginTop: 4, flexGrow: 0 },
  chatEmpty:     { color: C.DIM, fontSize: 13, lineHeight: 19, paddingVertical: 16 },
  chatMsg:       { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8, maxWidth: '85%' },
  chatMsgUser:   { backgroundColor: C.GREEN, alignSelf: 'flex-end' },
  chatMsgCoach:  { backgroundColor: C.SURF, alignSelf: 'flex-start', borderWidth: 1, borderColor: C.BORDER },
  chatMsgUserText:  { color: C.INPUT, fontSize: 14, lineHeight: 20 },
  chatMsgCoachText: { color: C.TEXT, fontSize: 14, lineHeight: 20 },
  chatTyping:    { color: C.DIM, fontSize: 12, fontStyle: 'italic', marginBottom: 8 },
  chatInputRow:  { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.BORDER },
  chatInput:     { flex: 1, backgroundColor: C.SURF, borderRadius: 16, borderWidth: 1, borderColor: C.BORDER, color: C.TEXT, fontSize: 14, paddingHorizontal: 14, paddingVertical: 10, maxHeight: 100 },
  chatSendBtn:   { width: 40, height: 40, borderRadius: 20, backgroundColor: C.GREEN, alignItems: 'center', justifyContent: 'center' },

  statsBar:  { flexDirection: 'row', alignItems: 'center', backgroundColor: C.SURF, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.BORDER },
  statChip:  { flex: 1, alignItems: 'center' },
  statLabel: { color: C.DIM, fontSize: 9, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.2 },
  statValue: { color: C.TEXT, fontSize: 15, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginTop: 2 },
  statDiv:   { width: 1, height: 28, backgroundColor: C.BORDER },

  scroll:        { flex: 1 },
  scrollContent: { paddingHorizontal: 16 },

  exCard:      { backgroundColor: C.SURF, borderRadius: 14, padding: 16, marginTop: 16, marginBottom: 6, borderWidth: 1, borderColor: C.BORDER },
  exCardTop:   { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  exName:      { color: C.TEXT, fontSize: 21, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', flex: 1, lineHeight: 26 },
  muscleChip:  { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, flexShrink: 0 },
  muscleChipText: { fontSize: 10, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 0.8 },
  prLine:      { color: C.DIM, fontSize: 12, marginTop: 10 },
  coachNote:   { color: C.GREEN, fontSize: 12, marginTop: 6, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  plateLine:   { color: C.GREEN, fontSize: 12, marginTop: 6, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  plateHintTap:{ color: C.DIM, fontSize: 10, fontWeight: '400' },
  rirLine:     { color: C.DIM2, fontSize: 12, marginTop: 6, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  cardioRx:    { color: C.TEXT, fontSize: 22, fontFamily: 'Archivo_800ExtraBold', letterSpacing: -0.4, marginTop: 4 },
  cardioWhy:   { color: C.DIM2, fontSize: 14, lineHeight: 20, marginTop: 8 },
  cardioLabel: { color: C.DIM, fontSize: 11, fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.4, marginTop: 22, marginBottom: 8 },
  cardioInput: {
    color: C.TEXT, fontSize: 30, fontFamily: 'Archivo_800ExtraBold',
    borderWidth: 1, borderColor: C.BORDER, borderRadius: 8,
    paddingVertical: 12, paddingHorizontal: 16, textAlign: 'center',
  },
  cardioWeekly: { color: C.DIM, fontSize: 12, lineHeight: 18, marginTop: 10 },
  cardioStrip: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    paddingHorizontal: 20, paddingBottom: 10,
  },
  cardioStripText: { color: C.DIM2, fontSize: 12, fontWeight: '600', fontFamily: 'Archivo_600SemiBold', flex: 1 },
  cardioChange:     { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  cardioChangeText: { color: C.GREEN, fontSize: 13, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  cardioOpt: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 13, paddingHorizontal: 14, borderRadius: 8,
    borderWidth: 1, borderColor: C.BORDER, marginBottom: 8,
  },
  cardioOptActive: { borderColor: C.GREEN },
  cardioOptLabel:  { color: C.TEXT, fontSize: 15, fontFamily: 'Archivo_800ExtraBold' },
  cardioOptNote:   { color: C.DIM, fontSize: 12, marginTop: 2 },
  cardioSkip:     { alignItems: 'center', paddingVertical: 14, marginTop: 4 },
  cardioSkipText: { color: C.DIM, fontSize: 14, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },

  // Exercise info modal
  infoScroll:   { paddingHorizontal: 20, marginTop: 4 },
  infoImage:    { width: '100%', height: 180, borderRadius: 12, marginBottom: 14, backgroundColor: C.SURF },
  videoBtn:     { backgroundColor: '#FF5F5218', borderWidth: 1, borderColor: '#FF5F5255', borderRadius: 10, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', marginBottom: 16 },
  videoBtnText: { color: C.RED, fontSize: 13, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  infoStepRow:  { flexDirection: 'row', gap: 10, marginBottom: 10, alignItems: 'flex-start' },
  infoStepNum:  { color: C.GREEN, fontSize: 13, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', width: 18, marginTop: 1 },
  infoStepText: { color: C.BODY, fontSize: 14, lineHeight: 20, flex: 1 },

  colHeaders: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginBottom: 4, marginTop: 10 },
  weightHint: { color: C.DIM, fontSize: 11, paddingHorizontal: 12, marginBottom: 8, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  colHeader:  { color: C.DIM, fontSize: 9, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.2 },
  repRange:   { color: C.GREEN, fontSize: 9, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 0.5, marginTop: 1 },

  addSetBtn:  { marginTop: 10, paddingVertical: 13, alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: C.BORDER, borderStyle: 'dashed' },
  addSetText: { color: C.DIM, fontSize: 14, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  rateBtn:    { marginTop: 12, paddingVertical: 15, alignItems: 'center', borderRadius: 12, backgroundColor: C.GREEN },
  rateBtnText:{ color: C.ON_ACCENT, fontSize: 15, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },

  // Rating modal — KAV is the root so the card lifts above the keyboard
  modalBack:  { flex: 1, backgroundColor: C.SCRIM, justifyContent: 'flex-end' },
  modalCard:  { backgroundColor: C.MODAL, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 24, paddingBottom: 44, borderTopWidth: 1, borderTopColor: C.BORDER },
  modalTitle: { color: C.TEXT, fontSize: 20, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  modalSub:   { color: C.DIM, fontSize: 10, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.5, marginTop: 22, marginBottom: 12 },

  ratingRow:     { flexDirection: 'row', gap: 8 },
  ratingBtn:     { flex: 1, paddingVertical: 14, borderRadius: 10, backgroundColor: C.SURF, alignItems: 'center', borderWidth: 1, borderColor: C.BORDER },
  ratingBtnOn:   { backgroundColor: C.GREEN + '1e', borderColor: C.GREEN },
  ratingNum:     { color: C.DIM2, fontSize: 20, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  ratingNumOn:   { color: C.GREEN },
  ratingLabel:   { color: C.DIM, fontSize: 10, marginTop: 4, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  ratingRir:     { color: C.DIM, fontSize: 8.5, marginTop: 2 },
  ratingLabelOn: { color: C.GREEN + 'cc' },

  noteInput: { backgroundColor: C.SURF, borderRadius: 10, padding: 14, color: C.TEXT, fontSize: 14, height: 80, borderWidth: 1, borderColor: C.BORDER, textAlignVertical: 'top' },

  nextBtn:     { backgroundColor: C.GREEN, borderRadius: 12, paddingVertical: 15, alignItems: 'center', marginTop: 20 },
  nextBtnOff:  { opacity: 0.25 },
  nextBtnText: { color: C.ON_ACCENT, fontSize: 16, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },

  exListCard:        { position: 'absolute', top: 56, right: 12, backgroundColor: C.STEPPER, borderRadius: 14, padding: 4, minWidth: 240, maxHeight: 380, borderWidth: 1, borderColor: C.BORDER, shadowColor: C.ON_ACCENT, shadowOpacity: 0.6, shadowRadius: 20, elevation: 12 },
  exListScroll:      { flexGrow: 0 },
  exListTitle:       { color: C.DIM, fontSize: 10, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.5, paddingHorizontal: 14, paddingVertical: 10 },
  exListRow:         { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 10 },
  exListRowCurrent:  { backgroundColor: C.GREEN_BG },
  exListDot:         { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },
  exListName:        { color: C.DIM2, fontSize: 14, fontWeight: '500' },
  exListNameCurrent: { color: C.TEXT, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  exListProgress:    { color: C.DIM, fontSize: 11, marginTop: 2 },
  exListCheck:       { color: C.GREEN, fontSize: 14, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },

  // Swap button (in exercise card header)
  exCardTopRight:  { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  swapIconBtn:     { padding: 4 },
  swapIconText:    { color: C.DIM, fontSize: 18, fontWeight: '500' },

  // Swap suggestions sheet
  swapBg:      { flex: 1, justifyContent: 'flex-end', backgroundColor: C.SCRIM },
  swapSheet:   { backgroundColor: C.MODAL, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 12, paddingBottom: 34, borderTopWidth: 1, borderTopColor: C.BORDER, maxHeight: '80%' },
  swapHandle:  { width: 36, height: 4, borderRadius: 2, backgroundColor: C.DIM, alignSelf: 'center', marginBottom: 16 },
  dragZone:    { paddingBottom: 10, paddingTop: 8, marginTop: -12 },
  swapTitle:   { color: C.TEXT, fontSize: 18, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', paddingHorizontal: 20, marginBottom: 2 },
  swapSub:     { color: C.DIM, fontSize: 12, fontWeight: '600', fontFamily: 'Archivo_600SemiBold', letterSpacing: 0.5, paddingHorizontal: 20, marginBottom: 12 },
  swapList:    { paddingHorizontal: 12 },
  swapRow:     { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 14, borderRadius: 10 },
  swapDot:     { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  swapRowName: { color: C.TEXT, fontSize: 15, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  swapRowMeta: { color: C.DIM, fontSize: 11, marginTop: 2 },
  swapRowArrow:{ color: C.DIM, fontSize: 20 },
  swapEmpty:   { color: C.DIM, fontSize: 14, textAlign: 'center', paddingVertical: 24 },
  swapCancelBtn:  { marginTop: 8, alignItems: 'center', paddingVertical: 14 },
  swapCancelText: { color: C.DIM, fontSize: 15 },

  // Scope selection modal
  scopeBg:    { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: C.SCRIM, padding: 24 },
  scopeCard:  { backgroundColor: C.MODAL, borderRadius: 18, padding: 20, width: '100%', borderWidth: 1, borderColor: C.BORDER },
  scopeTitle: { color: C.TEXT, fontSize: 19, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginBottom: 4 },
  scopeSub:   { color: C.DIM, fontSize: 13, marginBottom: 20, lineHeight: 18 },
  scopeBtn:   { backgroundColor: C.SURF, borderRadius: 12, padding: 16, marginBottom: 10, borderWidth: 1, borderColor: C.BORDER },
  scopeBtnPrimary:      { backgroundColor: C.GREEN + '1a', borderColor: C.GREEN },
  scopeBtnTitle:        { color: C.TEXT, fontSize: 16, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginBottom: 3 },
  scopeBtnTitlePrimary: { color: C.GREEN },
  scopeBtnDesc:         { color: C.DIM, fontSize: 12 },
  scopeBtnDescPrimary:  { color: C.GREEN + 'aa' },
});
