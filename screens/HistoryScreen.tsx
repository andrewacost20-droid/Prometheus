import React, { useState, useEffect, useCallback } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  View, Text, ScrollView, TouchableOpacity, ActivityIndicator,
  StyleSheet, SafeAreaView,
} from 'react-native';
import {
  getSessionsInRange, getSessionDetail,
  SessionSummary, SessionDetail, ExerciseSummary,
} from '../db/history';
import { getTodayPreview, getWeekStats, TodayPreview, WeekStats } from '../db/home';
import { getTopLiftTrends, LiftTrend } from '../db/stats';
import { generateDailyBrief } from '../db/coachVoice';
import type { UserProfile } from '../db/profile';
import { unitsOf, unitLabel, fmtVolume, toDisplay } from '../units';
import { shouldSuggestDeload, isDeloadWeek, deloadRationale } from '../db/deload';
import { isRestDay, restDayNote } from '../db/restday';
import { getRestDayCardio } from '../db/program';
import type { CardioPrescription } from '../db/cardio';
import { setDeloadWeek, snoozeDeload } from '../db/profile';
import type { UiPalette } from '../theme';
import { usePalette, useThemedStyles } from '../useTheme';

// ---------------------------------------------------------------------------
// Calendar helpers
// ---------------------------------------------------------------------------

/** Return the Sunday that starts the week containing `date`. */
function weekStart(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay()); // subtract day-of-week (0=Sun)
  return d;
}

function addDays(date: Date, n: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function addWeeks(date: Date, n: number): Date {
  return addDays(date, n * 7);
}

function toDate(d: Date | number): Date {
  return d instanceof Date ? d : new Date(d);
}

function sameDay(a: Date | number, b: Date | number): boolean {
  const da = toDate(a), db = toDate(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth()    === db.getMonth() &&
    da.getDate()     === db.getDate()
  );
}

function isFuture(date: Date): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date > today;
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function toMs(d: Date | number): number {
  return d instanceof Date ? d.getTime() : d;
}

function durationMinutes(start: Date | number, end: Date | number): number {
  const ms = toMs(end) - toMs(start);
  return isNaN(ms) || ms < 0 ? 0 : Math.round(ms / 60000);
}

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function formatWeekRange(sun: Date): string {
  const sat = addDays(sun, 6);
  if (sun.getMonth() === sat.getMonth()) {
    return `${MONTH_SHORT[sun.getMonth()]} ${sun.getDate()}–${sat.getDate()}, ${sun.getFullYear()}`;
  }
  return `${MONTH_SHORT[sun.getMonth()]} ${sun.getDate()} – ${MONTH_SHORT[sat.getMonth()]} ${sat.getDate()}, ${sun.getFullYear()}`;
}

// ---------------------------------------------------------------------------
// Rating labels
// ---------------------------------------------------------------------------

const RATING_LABELS: Record<number, string> = {
  1: 'Easy', 2: 'Light', 3: 'Solid', 4: 'Hard', 5: 'Max',
};

const RATING_COLORS: Record<number, string> = {
  1: '#4E9A6B', 2: '#7FB48F', 3: '#E0A63A', 4: '#E08A3A', 5: '#D9534F',
};

// ---------------------------------------------------------------------------
// HistoryScreen
// ---------------------------------------------------------------------------

interface Props {
  onStartWorkout:  () => void;
  onEditSession:   (sessionId: string) => void;
  onSetupCoach:    () => void;
  onAddWorkout:    (date: Date) => void;
  onOpenProgress:  () => void;
  onDeloadChanged?: () => void;
  profile?:        UserProfile | null;
  startingWorkout?: boolean;
}

export default function HistoryScreen({ onStartWorkout, onEditSession, onSetupCoach, onAddWorkout, onOpenProgress, onDeloadChanged, profile, startingWorkout }: Props) {
  const C = usePalette();
  const s = useThemedStyles(makeStyles);
  const [weekSun, setWeekSun]         = useState<Date>(() => weekStart(new Date()));
  const [preview, setPreview]         = useState<TodayPreview | null>(null);
  const [restCardio, setRestCardio]   = useState<CardioPrescription | null>(null);
  const [weekStats, setWeekStats]     = useState<WeekStats | null>(null);
  const [topLift, setTopLift]         = useState<LiftTrend | null>(null);
  const [deloadDue, setDeloadDue]     = useState(false);
  const [weeksTrained, setWeeksTrained] = useState(0);

  // ── Today card + stat chips ────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const [stats, lifts] = await Promise.all([getWeekStats(), getTopLiftTrends(1)]);
        setWeekStats(stats);
        setTopLift(lifts[0] ?? null);
        // Proactive deload: suggested after a real training block, never forced
        const trained = stats.streakWeeks;
        setWeeksTrained(trained);
        setDeloadDue(shouldSuggestDeload(profile, trained, null));
        if (profile?.activeProgramId) {
          const prev = await getTodayPreview(profile.activeProgramId, {
            done: stats.doneThisWeek,
            target: profile.daysPerWeek ?? null,
          });
          setPreview(prev); // template brief shows immediately
          // 'separate days' / 'you decide' put cardio on non-lifting days
          setRestCardio(await getRestDayCardio());
          if (prev) {
            // LLM voice (if a key is set) swaps in when it arrives
            const brief = await generateDailyBrief({
              sessionName:  prev.sessionName,
              goal:         profile.goal,
              experience:   profile.experience,
              age:          profile.age,
              sex:          profile.sex,
              bodyweight:   profile.bodyweight,
              doneThisWeek: stats.doneThisWeek,
              targetDays:   profile.daysPerWeek ?? null,
              streakWeeks:  stats.streakWeeks,
              exercises:    prev.exerciseFacts,
            }, prev.coachNote);
            if (brief !== prev.coachNote) setPreview({ ...prev, coachNote: brief });
          }
        }
      } catch { /* non-fatal — cards just stay hidden */ }
    })();
  }, [profile?.activeProgramId]);
  const [sessions, setSessions]       = useState<SessionSummary[]>([]);
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [detail, setDetail]           = useState<SessionDetail | null>(null);
  const [loadingWeek, setLoadingWeek] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // ── Load sessions whenever the displayed week changes ────────────────────
  const loadWeek = useCallback(async (sun: Date) => {
    setLoadingWeek(true);
    setSelectedDay(null);
    setDetail(null);
    try {
      const start = new Date(sun);
      start.setHours(0, 0, 0, 0);
      const end = addDays(sun, 6);
      end.setHours(23, 59, 59, 999);
      const result = await getSessionsInRange(start, end);
      setSessions(result);
    } finally {
      setLoadingWeek(false);
    }
  }, []);

  useEffect(() => { loadWeek(weekSun); }, [weekSun, loadWeek]);

  // ── Tap a trained day ────────────────────────────────────────────────────
  async function handleDayPress(day: Date) {
    if (isFuture(day)) return;
    const session = sessions.find(s => sameDay(s.startedAt, day));
    if (!session) {
      // Tapping an empty past/present day — toggle selection to show "Add workout" option
      if (selectedDay && sameDay(day, selectedDay)) {
        setSelectedDay(null);
        setDetail(null);
      } else {
        setSelectedDay(day);
        setDetail(null);
      }
      return;
    }

    setSelectedDay(day);
    setDetail(null);
    setLoadingDetail(true);
    try {
      const d = await getSessionDetail(session.id);
      setDetail(d);
    } finally {
      setLoadingDetail(false);
    }
  }

  // ── Navigate weeks ────────────────────────────────────────────────────────
  function prevWeek() { setWeekSun(d => addWeeks(d, -1)); }
  function nextWeek() {
    const next = addWeeks(weekSun, 1);
    if (next <= new Date()) setWeekSun(next);
  }
  const canGoNext = addWeeks(weekSun, 1) <= new Date();

  const today = new Date();

  return (
    <SafeAreaView style={s.root}>
      {/* ── Header ── */}
      <View style={s.header}>
        <View style={s.headerLeft}>
          <TouchableOpacity onPress={onSetupCoach} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="flame" size={22} color={C.GREEN} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onOpenProgress} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="stats-chart" size={19} color={C.DIM2} />
          </TouchableOpacity>
        </View>
        <Text style={s.appName}>PROMETHEUS</Text>
        <View style={{ width: 54 }} />
      </View>

      <ScrollView style={s.scroll} contentContainerStyle={s.scrollContent} showsVerticalScrollIndicator={false}>

        {/* ── Deload suggestion ── */}
        {deloadDue && !isDeloadWeek(profile) && (
          <View style={s.deloadCard}>
            <Text style={s.deloadLabel}>COACH SUGGESTS</Text>
            <Text style={s.deloadTitle}>Take a deload week</Text>
            <Text style={s.deloadBody}>{deloadRationale(weeksTrained)}</Text>
            <View style={s.deloadRow}>
              <TouchableOpacity
                style={s.deloadYes}
                activeOpacity={0.85}
                onPress={async () => {
                  const start = new Date();
                  start.setHours(0, 0, 0, 0);
                  start.setDate(start.getDate() - start.getDay());
                  await setDeloadWeek(start);
                  setDeloadDue(false);
                  onDeloadChanged?.();
                }}
              >
                <Text style={s.deloadYesText}>Start deload week</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={s.deloadNo}
                activeOpacity={0.7}
                onPress={async () => { await snoozeDeload(); setDeloadDue(false); }}
              >
                <Text style={s.deloadNoText}>Keep pushing</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {isDeloadWeek(profile) && (
          <View style={s.deloadActive}>
            <Text style={s.deloadActiveText}>
              Deload week — lighter loads and fewer sets. Normal programming returns next week.
            </Text>
          </View>
        )}

        {/* ── Rest day ─────────────────────────────────────────────────────
            The user chose their training days at intake; presenting a session
            on a day they said they were off contradicts their own plan. Still
            one tap from training if they want it. */}
        {preview && isRestDay(profile?.trainingDays) ? (
          <View style={s.todayCard}>
            <Text style={s.todayLabel}>TODAY · REST DAY</Text>
            <Text style={s.todayHeadline}>Recover</Text>
            <Text style={s.todayCoach}>Coach: {restDayNote(profile?.trainingDays)}</Text>
            {restCardio && (
              <View style={s.restCardio}>
                <Text style={s.restCardioTitle}>
                  {restCardio.minutes} min {restCardio.label.toLowerCase()}
                </Text>
                <Text style={s.restCardioSub}>
                  You asked for cardio on its own days — today's the day for it.
                </Text>
              </View>
            )}
            <TouchableOpacity
              style={[s.deloadNo, { marginTop: 16 }]}
              onPress={onStartWorkout}
              disabled={startingWorkout}
              activeOpacity={0.7}
            >
              <Text style={s.deloadNoText}>
                {startingWorkout ? 'Loading…' : `Train anyway — ${preview.sessionName}`}
              </Text>
            </TouchableOpacity>
          </View>
        ) : preview ? (
          <View style={s.todayCard}>
            {/* Deliberately just the session name. Sessions come from a ROTATION —
                the next one in sequence, not the one pinned to today's date — so
                that a weekday you habitually miss still gets trained. Week
                position was tried here and removed as noise; the coach note
                already carries "session N of M" for anyone who wants it. */}
            <Text style={s.todayLabel}>TODAY · {preview.sessionName.toUpperCase()}</Text>
            <Text style={s.todayHeadline}>
              {preview.exerciseCount} exercises · ~{preview.estMinutes} min
              {preview.cardioMinutes > 0 ? ` +${preview.cardioMinutes} cardio` : ''}
            </Text>
            <Text style={s.todayTeaser} numberOfLines={1}>
              {preview.exerciseNames.join(', ')}{preview.exerciseCount > preview.exerciseNames.length ? ' + more' : ''}
            </Text>
            {preview.coachNote && (
              <Text style={s.todayCoach}>Coach: {preview.coachNote}</Text>
            )}
            {/* Answers "is this working?" without the user going to look for it.
                Only shown when a lift in today's session has genuinely moved. */}
            {preview.progressNote && (
              <View style={s.progressPill}>
                <Ionicons name="trending-up" size={13} color={C.GREEN} />
                <Text style={s.progressPillText}>{preview.progressNote}</Text>
              </View>
            )}
            <TouchableOpacity
              style={[s.todayStartBtn, startingWorkout && { opacity: 0.6 }]}
              onPress={onStartWorkout}
              disabled={startingWorkout}
              activeOpacity={0.85}
            >
              <Text style={s.todayStartText}>{startingWorkout ? 'Loading…' : 'Start workout'}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={s.todayCard}>
            <Text style={s.todayLabel}>GET STARTED</Text>
            <Text style={s.todayHeadline}>No program yet</Text>
            <Text style={s.todayTeaser}>Answer a few questions and the coach builds your plan.</Text>
            <TouchableOpacity style={s.todayStartBtn} onPress={onSetupCoach} activeOpacity={0.85}>
              <Text style={s.todayStartText}>Set up my coach</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Stat chips ── */}
        {weekStats && (
          <View style={s.statRow}>
            <View style={s.statCard}>
              <Text style={s.statValue}>
                {weekStats.doneThisWeek}
                <Text style={s.statValueDim}>/{profile?.daysPerWeek ?? '—'}</Text>
              </Text>
              <Text style={s.statLabel}>days this week</Text>
            </View>
            <View style={s.statCard}>
              <Text style={s.statValue}>{weekStats.streakWeeks} wk</Text>
              <Text style={s.statLabel}>streak</Text>
            </View>
            <View style={s.statCard}>
              <Text style={s.statValue}>{topLift ? Math.round(toDisplay(topLift.currentE1RM, unitsOf(profile?.units))) : '—'}</Text>
              <Text style={s.statLabel} numberOfLines={1}>
                {topLift ? `${topLift.name.split(' ').slice(0, 2).join(' ').toLowerCase()} e1RM` : 'top lift e1RM'}
              </Text>
            </View>
          </View>
        )}

        {/* ── Calendar card ── */}
        <View style={s.calCard}>
          {/* Week navigation */}
          <View style={s.calNav}>
            <TouchableOpacity onPress={prevWeek} style={s.navBtn} hitSlop={HIT}>
              <Text style={s.navArrow}>‹</Text>
            </TouchableOpacity>
            <Text style={s.weekLabel}>{formatWeekRange(weekSun)}</Text>
            <TouchableOpacity
              onPress={nextWeek}
              style={s.navBtn}
              hitSlop={HIT}
              disabled={!canGoNext}
            >
              <Text style={[s.navArrow, !canGoNext && s.navArrowDim]}>›</Text>
            </TouchableOpacity>
          </View>

          {/* Day strip */}
          {loadingWeek ? (
            <View style={s.calLoading}>
              <ActivityIndicator color={C.GREEN} />
            </View>
          ) : (
            <View style={s.dayStrip}>
              {DAY_LABELS.map((label, i) => {
                const day        = addDays(weekSun, i);
                const isToday    = sameDay(day, today);
                const future     = isFuture(day);
                const trained    = sessions.some(s => sameDay(s.startedAt, day));
                const isSelected = selectedDay != null && sameDay(day, selectedDay);

                return (
                  <TouchableOpacity
                    key={i}
                    style={s.dayCol}
                    onPress={() => handleDayPress(day)}
                    disabled={future}
                    activeOpacity={trained ? 0.7 : 1}
                  >
                    <Text style={[s.dayLabel, future && s.dayLabelFuture]}>{label}</Text>
                    <View style={[
                      s.dayCircle,
                      isToday    && s.dayCircleToday,
                      trained    && s.dayCircleTrained,
                      isSelected && s.dayCircleSelected,
                    ]}>
                      <Text style={[
                        s.dayNum,
                        future     && s.dayNumFuture,
                        trained    && s.dayNumTrained,
                        isSelected && s.dayNumSelected,
                      ]}>
                        {day.getDate()}
                      </Text>
                    </View>
                    {trained && (
                      <View style={[s.trainedDot, isSelected && s.trainedDotSelected]} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>

        {/* ── Session detail ── */}
        {selectedDay && (
          <View style={s.detailCard}>
            {loadingDetail ? (
              <View style={s.detailLoading}>
                <ActivityIndicator color={C.GREEN} />
              </View>
            ) : detail ? (
              <SessionDetailView detail={detail} U={unitsOf(profile?.units)} onEdit={() => onEditSession(detail.id)} />
            ) : (
              <View style={s.addWorkoutCard}>
                <Text style={s.addWorkoutDate}>
                  {selectedDay!.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
                </Text>
                <Text style={s.addWorkoutNone}>No workout recorded</Text>
                <TouchableOpacity style={s.addWorkoutBtn} onPress={() => onAddWorkout(selectedDay!)}>
                  <Text style={s.addWorkoutBtnText}>+ Add workout</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* ── Empty state (no day selected, no sessions this week) ── */}
        {!selectedDay && !loadingWeek && sessions.length === 0 && (
          <View style={s.emptyCard}>
            <Text style={s.emptyTitle}>No workouts this week</Text>
            <Text style={s.emptyBody}>Start today's session from the card above. Trained days will appear highlighted on the calendar.</Text>
          </View>
        )}

        {/* ── Prompt when no day selected but there are sessions ── */}
        {!selectedDay && !loadingWeek && sessions.length > 0 && (
          <View style={s.emptyCard}>
            <Text style={s.emptyTitle}>{sessions.length} workout{sessions.length > 1 ? 's' : ''} this week</Text>
            <Text style={s.emptyBody}>Tap a highlighted day to see the full session breakdown.</Text>
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Session detail sub-component
// ---------------------------------------------------------------------------

function SessionDetailView({ detail, onEdit, U }: { detail: SessionDetail; onEdit: () => void; U: 'lb' | 'kg' }) {
  const s = useThemedStyles(makeStyles);
  const dur = durationMinutes(detail.startedAt, detail.completedAt);
  const totalVolume = detail.exercises
    .flatMap(ex => ex.sets)
    .filter(s => s.actualWeight != null)
    .reduce((sum, s) => sum + (s.actualWeight ?? 0) * (s.actualReps ?? s.plannedReps ?? 0), 0);

  return (
    <>
      {/* Session header */}
      <View style={s.detailHeader}>
        <View style={s.detailNameRow}>
          <Text style={s.detailName}>{detail.name}</Text>
          <TouchableOpacity style={s.editBtn} onPress={onEdit} activeOpacity={0.7}>
            <Text style={s.editBtnText}>Edit</Text>
          </TouchableOpacity>
        </View>
        <View style={s.detailMeta}>
          <MetaChip label={`${dur} min`} />
          <MetaChip label={fmtVolume(totalVolume, U)} />
          <MetaChip label={`${detail.exercises.length} exercises`} />
        </View>
      </View>

      {/* Exercises */}
      {detail.exercises.map((ex, idx) => (
        <ExerciseBlock key={ex.id} ex={ex} U={U} isLast={idx === detail.exercises.length - 1} />
      ))}
    </>
  );
}

function MetaChip({ label }: { label: string }) {
  const s = useThemedStyles(makeStyles);
  return (
    <View style={s.metaChip}>
      <Text style={s.metaChipText}>{label}</Text>
    </View>
  );
}

function ExerciseBlock({ ex, isLast, U }: { ex: ExerciseSummary; isLast: boolean; U: 'lb' | 'kg' }) {
  const s = useThemedStyles(makeStyles);
  // Only show sets with real actual values — planned-only sets were never performed.
  const doneSets = ex.sets.filter(s => s.actualWeight != null);

  return (
    <View style={[s.exBlock, !isLast && s.exBlockBorder]}>
      <View style={s.exBlockHeader}>
        <Text style={s.exBlockName}>{ex.variationName}</Text>
        {ex.difficultyRating != null && (
          <View style={[s.ratingBadge, { backgroundColor: RATING_COLORS[ex.difficultyRating] + '22', borderColor: RATING_COLORS[ex.difficultyRating] + '55' }]}>
            <Text style={[s.ratingBadgeText, { color: RATING_COLORS[ex.difficultyRating] }]}>
              {ex.difficultyRating} · {RATING_LABELS[ex.difficultyRating]}
            </Text>
          </View>
        )}
      </View>

      {/* Sets */}
      <View style={s.setsGrid}>
        {doneSets.length === 0 ? (
          <Text style={s.noSetsText}>No completed sets recorded</Text>
        ) : (
          doneSets.map((set, i) => {
            const w = set.actualWeight ?? set.plannedWeight ?? 0;
            const r = set.actualReps   ?? set.plannedReps   ?? 0;
            return (
              <View key={set.id} style={s.setChip}>
                <Text style={s.setChipNum}>{i + 1}</Text>
                <Text style={s.setChipVal}>{toDisplay(w, U)} × {r}</Text>
              </View>
            );
          })
        )}
      </View>

      {/* Note */}
      {ex.note ? (
        <View style={s.noteRow}>
          <Text style={s.noteIcon}>✎</Text>
          <Text style={s.noteText}>{ex.note}</Text>
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Constants & styles
// ---------------------------------------------------------------------------

const HIT = { top: 12, bottom: 12, left: 16, right: 16 };


const makeStyles = (C: UiPalette) => StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.BG },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 8 },

  // Header
  header:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 },
  headerLeft:  { flexDirection: 'row', alignItems: 'center', gap: 14 },
  appName:     { color: C.TEXT, fontSize: 16, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.5 },
  coachBtn:    { fontSize: 22 },

  // Deload
  deloadCard:   { backgroundColor: C.CAUTION_BG, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: C.CAUTION + '55', marginBottom: 12 },
  deloadLabel:  { color: C.CAUTION, fontSize: 10, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.4, marginBottom: 8 },
  deloadTitle:  { color: C.TEXT, fontSize: 19, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginBottom: 6 },
  deloadBody:   { color: C.DIM2, fontSize: 13.5, lineHeight: 20, marginBottom: 14 },
  deloadRow:    { flexDirection: 'row', gap: 8 },
  deloadYes:    { flex: 1, backgroundColor: C.CAUTION, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  deloadYesText:{ color: C.BG, fontSize: 14, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },
  deloadNo:     { flex: 1, borderWidth: 1, borderColor: C.BORDER, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  deloadNoText: { color: C.DIM2, fontSize: 14, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  deloadActive: { backgroundColor: C.CAUTION_BG, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: C.CAUTION + '44', marginBottom: 12 },
  deloadActiveText: { color: C.CAUTION, fontSize: 13, lineHeight: 19, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },

  // Today card
  todayCard:     { backgroundColor: C.GREEN_BG, borderRadius: 18, padding: 18, borderWidth: 1, borderColor: C.GREEN + '44', marginBottom: 12 },
  todayLabel:    { color: C.GREEN, fontSize: 10, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.4, marginBottom: 8 },
  todayHeadline: { color: C.TEXT, fontSize: 21, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginBottom: 4 },
  todayTeaser:   { color: C.DIM2, fontSize: 13, marginBottom: 10, lineHeight: 18 },
  todayCoach:    { color: C.GREEN, fontSize: 12.5, fontWeight: '600', fontFamily: 'Archivo_600SemiBold', marginBottom: 14, lineHeight: 17 },
  todayStartBtn: { backgroundColor: C.GREEN, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  todayStartText:{ color: C.ON_ACCENT, fontSize: 16, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },

  // Stat chips
  statRow:      { flexDirection: 'row', gap: 8, marginBottom: 12 },
  statCard:     { flex: 1, backgroundColor: C.SURF, borderRadius: 14, borderWidth: 1, borderColor: C.BORDER, paddingVertical: 12, paddingHorizontal: 6, alignItems: 'center' },
  statValue:    { color: C.TEXT, fontSize: 17, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },
  statValueDim: { color: C.DIM, fontSize: 13, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  statLabel:    { color: C.DIM2, fontSize: 10.5, marginTop: 3 },

  // Calendar card
  calCard:    { backgroundColor: C.SURF, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: C.BORDER, marginBottom: 14 },
  calNav:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 },
  navBtn:     { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  navArrow:   { color: C.TEXT, fontSize: 26, lineHeight: 30 },
  navArrowDim:{ color: C.DIM },
  weekLabel:  { color: C.DIM2, fontSize: 13, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  calLoading: { height: 72, alignItems: 'center', justifyContent: 'center' },

  // Day strip
  dayStrip: { flexDirection: 'row', justifyContent: 'space-between' },
  dayCol:   { alignItems: 'center', flex: 1, gap: 6 },
  dayLabel: { color: C.DIM2, fontSize: 11, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 0.5 },
  dayLabelFuture: { color: C.DIM },

  dayCircle:         { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dayCircleToday:    { borderWidth: 1, borderColor: C.DIM2 },
  dayCircleTrained:  { backgroundColor: C.GREEN + '28' },
  dayCircleSelected: { backgroundColor: C.GREEN },

  dayNum:         { color: C.DIM2, fontSize: 15, fontWeight: '500' },
  dayNumFuture:   { color: C.DIM },
  dayNumTrained:  { color: C.GREEN, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  dayNumSelected: { color: C.ON_ACCENT, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },

  trainedDot:         { width: 5, height: 5, borderRadius: 2.5, backgroundColor: C.GREEN + '80' },
  trainedDotSelected: { backgroundColor: C.GREEN },

  // Detail card
  detailCard:    { backgroundColor: C.SURF, borderRadius: 16, borderWidth: 1, borderColor: C.BORDER, overflow: 'hidden', marginBottom: 14 },
  detailLoading: { height: 120, alignItems: 'center', justifyContent: 'center' },
  detailHeader:  { padding: 16, borderBottomWidth: 1, borderBottomColor: C.BORDER },
  detailNameRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 8 },
  detailName:    { color: C.TEXT, fontSize: 18, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', flex: 1 },
  editBtn:       { backgroundColor: '#FF704318', borderWidth: 1, borderColor: '#FF704355', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16 },
  editBtnText:   { color: '#FF7043', fontSize: 13, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  detailMeta:    { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },

  metaChip:     { backgroundColor: C.SURF2, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, borderWidth: 1, borderColor: C.BORDER },
  metaChipText: { color: C.DIM2, fontSize: 12, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },

  // Exercise block
  exBlock:        { padding: 16 },
  exBlockBorder:  { borderBottomWidth: 1, borderBottomColor: C.BORDER },
  exBlockHeader:  { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 10 },
  exBlockName:    { color: C.TEXT, fontSize: 15, fontWeight: '600', fontFamily: 'Archivo_600SemiBold', flex: 1 },

  ratingBadge:     { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, borderWidth: 1, flexShrink: 0 },
  ratingBadgeText: { fontSize: 11, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },

  // Sets grid
  setsGrid:   { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  noSetsText: { color: C.DIM, fontSize: 12 },
  setChip:    { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: C.SURF2, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: C.BORDER },
  setChipNum: { color: C.DIM, fontSize: 11, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', minWidth: 12 },
  setChipVal: { color: C.TEXT, fontSize: 13, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },

  // Note
  noteRow:  { flexDirection: 'row', gap: 6, marginTop: 8, alignItems: 'flex-start' },
  noteIcon: { color: C.DIM, fontSize: 12, marginTop: 1 },
  noteText: { color: C.DIM2, fontSize: 13, flex: 1, lineHeight: 18 },

  // Empty states
  emptyCard:  { backgroundColor: C.SURF, borderRadius: 16, padding: 24, borderWidth: 1, borderColor: C.BORDER, alignItems: 'center' },
  emptyTitle: { color: C.TEXT, fontSize: 16, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginBottom: 8 },
  emptyBody:  { color: C.DIM2, fontSize: 13, textAlign: 'center', lineHeight: 20 },
  emptyText:  { color: C.DIM, fontSize: 13, padding: 24, textAlign: 'center' },

  addWorkoutCard:    { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 20 },
  addWorkoutDate:    { color: C.TEXT, fontSize: 15, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginBottom: 4 },
  addWorkoutNone:    { color: C.DIM2, fontSize: 13, marginBottom: 20 },
  addWorkoutBtn:     { backgroundColor: C.GREEN, paddingVertical: 12, paddingHorizontal: 32, borderRadius: 10 },
  addWorkoutBtnText: { color: C.ON_ACCENT, fontSize: 15, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },

  progressPill: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 7,
    marginTop: 12, paddingTop: 12,
    borderTopWidth: 1, borderTopColor: C.BORDER,
  },
  progressPillText: { color: C.GREEN, fontSize: 13, lineHeight: 18, flex: 1, fontFamily: 'Archivo_600SemiBold' },

  // Cardio shown on a rest day — what "separate days" means in practice
  restCardio: {
    marginTop: 16, paddingTop: 14,
    borderTopWidth: 1, borderTopColor: C.BORDER,
  },
  restCardioTitle: { color: C.TEXT, fontSize: 17, fontFamily: 'Archivo_800ExtraBold', letterSpacing: -0.3 },
  restCardioSub:   { color: C.DIM, fontSize: 12, lineHeight: 17, marginTop: 4 },
});
