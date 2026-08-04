import React, { useState, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, SafeAreaView,
  ScrollView, ActivityIndicator, Alert, TextInput,
} from 'react-native';
import { saveProfile, saveActiveProgramId, UserProfile } from '../db/profile';
import { findEquipmentGaps, gapWarning } from '../db/gaps';
import { allVariationsForGapCheck } from '../db/program';
import { generateProgramForProfile } from '../db/program';
import { EQUIPMENT_CATALOG, PRESET_ITEMS, EquipCategory } from '../db/equipmentCatalog';
import { requestPermission, setNotificationsEnabled, scheduleTrainingReminders } from '../notifications';
import type { UiPalette } from '../theme';
import { usePalette, useThemedStyles } from '../useTheme';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Option {
  label: string;
  sublabel?: string;
  value: string;
}

interface Step {
  field: string;
  headline: string;
  subheadline?: string;
  options: Option[];
}

// ---------------------------------------------------------------------------
// Questions 1–5 — coach voice throughout
// ---------------------------------------------------------------------------

const STEPS: Step[] = [
  {
    field: 'daysPerWeek',
    headline: 'How many days a week\ncan you actually train?',
    subheadline: 'Be honest — consistency beats volume every time.',
    options: [
      { label: '2 days', value: '2', sublabel: 'Minimalist — make every session count' },
      { label: '3 days', value: '3', sublabel: 'The sweet spot for most people' },
      { label: '4 days', value: '4', sublabel: 'Solid volume, good recovery balance' },
      { label: '5 days', value: '5', sublabel: 'High frequency — you\'re committed' },
      { label: '6 days', value: '6', sublabel: 'Advanced — recovery becomes your job' },
    ],
  },
  {
    field: 'splitType',
    headline: 'What split do you\nwant to run?',
    subheadline: 'I\'ll build the program around your choice.',
    options: [
      { label: 'Upper / Lower',        value: 'upper_lower',    sublabel: 'Alternates upper and lower body days' },
      { label: 'Push / Pull / Legs',   value: 'push_pull_legs', sublabel: 'Classic bodybuilder split, high volume' },
      { label: 'Full Body',            value: 'full_body',      sublabel: 'Every muscle every session, great for 3 days' },
      { label: 'Pick the best for me', value: 'coach_decides',  sublabel: 'I\'ll choose based on your goal and schedule' },
    ],
  },
  {
    field: 'goal',
    headline: 'What\'s your main\ngoal right now?',
    subheadline: 'This shapes everything — rep ranges, rest, intensity.',
    options: [
      { label: 'Build muscle',    value: 'hypertrophy', sublabel: 'Size and definition — hypertrophy focus' },
      { label: 'Get stronger',    value: 'strength',    sublabel: 'Heavier lifts, lower reps, progressive overload' },
      { label: 'Lose fat',        value: 'fat_loss',    sublabel: 'Preserve muscle while cutting body fat' },
      { label: 'General fitness', value: 'general',     sublabel: 'Balanced health, strength, and conditioning' },
    ],
  },
  {
    field: 'experience',
    headline: 'How long have you\nbeen training seriously?',
    subheadline: 'No judgment — I need to calibrate the programming.',
    options: [
      { label: 'New to lifting', value: 'beginner',     sublabel: 'Under 1 year, still learning the basics' },
      { label: 'Intermediate',   value: 'intermediate', sublabel: '1–3 years, solid form, know the lifts' },
      { label: 'Advanced',       value: 'advanced',     sublabel: '3+ years, chasing marginal gains' },
    ],
  },
  {
    field: 'equipment',
    headline: 'What do you have\naccess to?',
    subheadline: 'Pick the closest match — you\'ll fine-tune the exact equipment next.',
    options: [
      { label: 'Full commercial gym', value: 'commercial_gym', sublabel: 'Cables, machines, free weights — the works' },
      { label: 'Home gym (limited)',  value: 'home_gym_basic', sublabel: 'Dumbbells, bench, maybe a barbell' },
      { label: 'Bodyweight only',     value: 'bodyweight',     sublabel: 'No equipment — keep it simple' },
    ],
  },
  {
    field: 'sessionMinutes',
    headline: 'How much time do you\nhave per session?',
    subheadline: 'I\'ll fit the work to your schedule — quality over quantity.',
    options: [
      { label: '30 minutes',  value: '30', sublabel: 'In and out — the essentials only' },
      { label: '45 minutes',  value: '45', sublabel: 'Efficient — compounds plus key accessories' },
      { label: '60 minutes',  value: '60', sublabel: 'The standard — full session' },
      { label: '75+ minutes', value: '75', sublabel: 'No compromises — everything programmed' },
    ],
  },
  {
    field: 'cardioPlacement',
    headline: 'Want cardio in\nyour program?',
    subheadline: 'I\'ll pick what and how long — you can change it in Settings.',
    options: [
      { label: 'Yes — added on top',   value: 'finisher',        sublabel: 'Cardio after your lifts, on top of the time you gave me' },
      { label: 'Yes — inside my time', value: 'finisher_within', sublabel: 'Cardio comes out of your session budget — fewer lifts, same total. If your sessions are too short to fit both, I\'ll move it to your off days' },
      { label: 'Yes — separate days',  value: 'separate',        sublabel: 'On its own, away from lifting days' },
      { label: 'Yes — you decide',     value: 'both',            sublabel: 'I\'ll place it based on the day and your goal' },
      { label: 'No cardio',            value: 'none',            sublabel: 'Lifting only' },
    ],
  },
];

// ---------------------------------------------------------------------------
// Injury options (values match INJURY_MOVEMENT_SWAP keys in db/program.ts)
// ---------------------------------------------------------------------------

const INJURY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'shoulder',   label: 'Shoulder' },
  { value: 'elbow',      label: 'Elbow' },
  { value: 'wrist',      label: 'Wrist' },
  { value: 'lower_back', label: 'Lower back' },
  { value: 'hip',        label: 'Hip' },
  { value: 'knee',       label: 'Knee' },
];

const EQUIP_SECTIONS: Array<{ key: EquipCategory; title: string }> = [
  { key: 'free_weights', title: 'Free Weights' },
  { key: 'machines',     title: 'Machines' },
  { key: 'other',        title: 'Other' },
  // Cardio machines gate which modalities the coach can prescribe. 'Outdoor
  // space' is here too, because walking and running need nothing else.
  { key: 'cardio',       title: 'Cardio' },
];

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const SUMMARY_LABELS: Record<string, Record<string, string>> = {
  splitType: {
    upper_lower:    'Upper / Lower',
    push_pull_legs: 'Push / Pull / Legs',
    full_body:      'Full Body',
    coach_decides:  'Coach picks best split',
  },
  goal: {
    hypertrophy: 'Build muscle',
    strength:    'Get stronger',
    fat_loss:    'Lose fat',
    general:     'General fitness',
  },
  experience: {
    beginner:     'New to lifting',
    intermediate: 'Intermediate',
    advanced:     'Advanced',
  },
  equipment: {
    commercial_gym: 'Full commercial gym',
    home_gym_basic: 'Home gym (limited)',
    bodyweight:     'Bodyweight only',
  },
};

function formatTrainingDays(trainingDays: string): string {
  if (!trainingDays) return '—';
  return trainingDays
    .split(',')
    .map(d => DAY_LABELS[parseInt(d, 10)] ?? '?')
    .join(' · ');
}

// ---------------------------------------------------------------------------
// OnboardingScreen
// ---------------------------------------------------------------------------

// stepIdx: 0–6 = questions (6 = cardio), 7 = equipment grid, 8 = injuries,
// 9 = about you, 10 = baselines, 11 = day picker, 12 = safety, 13 = notify, 14 = summary
const EQUIP_IDX      = 7;
const INJURY_IDX     = 8;
const ABOUT_IDX      = 9;
const BASELINE_IDX   = 10;
const DAY_PICKER_IDX = 11;
const SAFETY_IDX     = 12;
const NOTIFY_IDX     = 13;
const SUMMARY_IDX    = 14;
const TOTAL_STEPS    = 12; // question steps shown in the dot row

interface Props {
  onComplete: () => void;
  initialProfile?: Partial<UserProfile>;
}

export default function OnboardingScreen({ onComplete, initialProfile }: Props) {
  const s = useThemedStyles(makeStyles);
  const [stepIdx, setStepIdx] = useState(0);
  const [saving, setSaving]   = useState(false);

  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    if (!initialProfile) return {} as Record<string, string>;
    return {
      daysPerWeek:    initialProfile.daysPerWeek != null ? String(initialProfile.daysPerWeek) : '',
      splitType:      initialProfile.splitType   ?? '',
      goal:           initialProfile.goal        ?? '',
      experience:     initialProfile.experience  ?? '',
      equipment:      initialProfile.equipment   ?? '',
      trainingDays:   initialProfile.trainingDays ?? '',
      sessionMinutes: initialProfile.sessionMinutes != null ? String(initialProfile.sessionMinutes) : '',
      equipmentItems: initialProfile.equipmentItems ?? '',
      injuries:       initialProfile.injuries ?? '',
      // Seed from the saved profile so re-running intake doesn't silently
      // reset cardio. Enabled-but-null placement falls back to 'finisher';
      // disabled maps to 'none' so the existing choice stays selected.
      cardioPlacement: initialProfile.cardioEnabled
        ? (initialProfile.cardioPlacement ?? 'finisher')
        : (initialProfile.cardioEnabled === false ? 'none' : ''),
    };
  });

  const [baselines, setBaselines] = useState({
    squat:    initialProfile?.baselineSquat    != null ? String(initialProfile.baselineSquat)    : '',
    bench:    initialProfile?.baselineBench    != null ? String(initialProfile.baselineBench)    : '',
    deadlift: initialProfile?.baselineDeadlift != null ? String(initialProfile.baselineDeadlift) : '',
  });

  const [about, setAbout] = useState({
    age:        initialProfile?.age        != null ? String(initialProfile.age)        : '',
    sex:        initialProfile?.sex        ?? '',
    bodyweight: initialProfile?.bodyweight != null ? String(initialProfile.bodyweight) : '',
  });

  const daysNeeded = parseInt(answers.daysPerWeek ?? '0', 10) || 0;

  const selectedDaySet: Set<number> = new Set(
    answers.trainingDays
      ? answers.trainingDays.split(',').map(Number).filter(n => !isNaN(n))
      : [],
  );

  function toggleDay(dayIdx: number) {
    const next = new Set(selectedDaySet);
    if (next.has(dayIdx)) {
      next.delete(dayIdx);
    } else if (next.size < daysNeeded) {
      next.add(dayIdx);
    }
    const sorted = Array.from(next).sort((a, b) => a - b);
    setAnswers(prev => ({ ...prev, trainingDays: sorted.join(',') }));
  }

  function handleSelect(field: string, value: string) {
    setAnswers(prev => {
      const next = { ...prev, [field]: value };
      // Picking an equipment preset resets the granular item list to its preset
      if (field === 'equipment') {
        next.equipmentItems = (PRESET_ITEMS[value] ?? []).join(',');
      }
      return next;
    });
    setTimeout(() => setStepIdx(i => i + 1), 120);
  }

  // ── Equipment grid helpers ────────────────────────────────────────────────
  const ownedItems: Set<string> = new Set(
    (answers.equipmentItems ?? '').split(',').map(s => s.trim()).filter(Boolean),
  );

  // Warn when the current selection makes a muscle group untrainable. Recomputed
  // as they toggle, because that is when the gap appears.
  const [gapNote, setGapNote] = useState<string | null>(null);
  // What time of day training reminders fire. Previously hardcoded to 17:00,
  // which is wrong for anyone who trains before work.
  const [reminderHour, setReminderHour] = useState<number>(
    initialProfile?.reminderHour ?? 17,
  );
  useEffect(() => {
    if (stepIdx !== EQUIP_IDX) return;
    (async () => {
      try {
        const owned = ownedItems.size > 0
          ? ownedItems
          : new Set(PRESET_ITEMS[answers.equipment] ?? []);
        const vars = await allVariationsForGapCheck();
        setGapNote(gapWarning(findEquipmentGaps(owned, vars)));
      } catch { setGapNote(null); }   // never block intake on this
    })();
  }, [stepIdx, answers.equipmentItems, answers.equipment]);

  function toggleItem(id: string) {
    const next = new Set(ownedItems);
    if (next.has(id)) next.delete(id); else next.add(id);
    setAnswers(prev => ({ ...prev, equipmentItems: Array.from(next).join(',') }));
  }

  // ── Injury helpers ────────────────────────────────────────────────────────
  const injurySet: Set<string> = new Set(
    (answers.injuries ?? '').split(',').map(s => s.trim()).filter(Boolean),
  );

  function toggleInjury(value: string) {
    const next = new Set(injurySet);
    if (next.has(value)) next.delete(value); else next.add(value);
    setAnswers(prev => ({ ...prev, injuries: Array.from(next).join(',') }));
  }

  async function handleSave() {
    setSaving(true);
    try {
      const profile: Omit<UserProfile, 'activeProgramId'> = {
        daysPerWeek:    parseInt(answers.daysPerWeek, 10),
        splitType:      answers.splitType,
        goal:           answers.goal,
        experience:     answers.experience,
        equipment:      answers.equipment,
        trainingDays:   answers.trainingDays ?? '',
        sessionMinutes: parseInt(answers.sessionMinutes, 10) || null,
        equipmentItems: answers.equipmentItems ?? '',
        injuries:       answers.injuries ?? '',
        age:            parseInt(about.age, 10) || null,
        sex:            about.sex || null,
        bodyweight:     parseFloat(about.bodyweight) || null,
        baselineSquat:    parseFloat(baselines.squat)    || null,
        baselineBench:    parseFloat(baselines.bench)    || null,
        baselineDeadlift: parseFloat(baselines.deadlift) || null,
        barWeight:        initialProfile?.barWeight ?? null,
        units:            initialProfile?.units ?? null,
        lastDeloadAt:     initialProfile?.lastDeloadAt ?? null,
        deloadWeekStart:  initialProfile?.deloadWeekStart ?? null, // preserved across re-runs
        cardioEnabled:    (answers.cardioPlacement ?? 'none') !== 'none',
        cardioPlacement:  answers.cardioPlacement === 'none' ? null : (answers.cardioPlacement ?? null),
        cardioMinutes:    initialProfile?.cardioMinutes ?? null,   // null = goal default
        cardioLiked:      initialProfile?.cardioLiked ?? '',
        cardioDisliked:   initialProfile?.cardioDisliked ?? '',
        reminderHour:     reminderHour,
      };
      await saveProfile(profile);
      const programId = await generateProgramForProfile(
        profile,
        initialProfile?.activeProgramId ?? null,
      );
      await saveActiveProgramId(programId);
      onComplete();
    } catch (e) {
      Alert.alert('Could not build your program', String(e));
    } finally {
      setSaving(false);
    }
  }

  // ── Safety + privacy acknowledgement ─────────────────────────────────────
  if (stepIdx === SAFETY_IDX) {
    return (
      <SafeAreaView style={s.root}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => setStepIdx(DAY_PICKER_IDX)} hitSlop={HIT}>
            <Text style={s.backText}>‹ Back</Text>
          </TouchableOpacity>
          <View style={{ width: 50 }} />
          <View style={{ width: 50 }} />
        </View>

        <ScrollView contentContainerStyle={s.questionContent} showsVerticalScrollIndicator={false}>
          <View style={s.questionBlock}>
            <Text style={s.headline}>Before we start.</Text>
            <Text style={s.subheadline}>Two things worth knowing.</Text>
          </View>

          <View style={s.safetyCard}>
            <Text style={s.safetyTitle}>Your data stays on this phone</Text>
            <Text style={s.safetyBody}>
              No account, no sign-in, no server. Your workouts are stored on this device only.
              That also means deleting the app deletes your history, so export a backup now and
              then from the Progress screen.
            </Text>
          </View>

          <View style={s.safetyCard}>
            <Text style={s.safetyTitle}>This is coaching, not medical advice</Text>
            <Text style={s.safetyBody}>
              Your coach programs from established training principles, but it is not a doctor and
              cannot see your form. Talk to a healthcare professional before starting, especially
              with an injury or a medical condition. If a movement causes sharp pain, stop it, swap
              it, and note what happened.
            </Text>
          </View>

          <TouchableOpacity
            style={[s.confirmBtn, { marginTop: 24 }]}
            onPress={() => setStepIdx(NOTIFY_IDX)}
            activeOpacity={0.8}
          >
            <Text style={s.confirmBtnText}>Got it →</Text>
          </TouchableOpacity>
          <View style={{ height: 40 }} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Notifications opt-in ─────────────────────────────────────────────────
  if (stepIdx === NOTIFY_IDX) {
    const dayNames = (answers.trainingDays ?? '')
      .split(',').filter(Boolean)
      .map(d => DAY_LABELS[parseInt(d, 10)] ?? '').join(', ');

    async function choose(on: boolean) {
      if (on) {
        const granted = await requestPermission();
        await setNotificationsEnabled(granted);
        if (granted) await scheduleTrainingReminders(answers.trainingDays ?? '', reminderHour);
      } else {
        await setNotificationsEnabled(false);
      }
      setStepIdx(SUMMARY_IDX);
    }

    return (
      <SafeAreaView style={s.root}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => setStepIdx(SAFETY_IDX)} hitSlop={HIT}>
            <Text style={s.backText}>‹ Back</Text>
          </TouchableOpacity>
          <View style={{ width: 50 }} />
          <View style={{ width: 50 }} />
        </View>

        <ScrollView contentContainerStyle={s.questionContent} showsVerticalScrollIndicator={false}>
          <View style={s.questionBlock}>
            <Text style={s.headline}>Want me to{'\n'}nudge you?</Text>
            <Text style={s.subheadline}>Two kinds of notification, both optional, both off unless you say yes.</Text>
          </View>

          <View style={s.safetyCard}>
            <Text style={s.safetyTitle}>Rest timer alerts</Text>
            <Text style={s.safetyBody}>
              Your phone buzzes when a rest period ends, so you can pocket it between sets instead
              of watching a countdown.
            </Text>
          </View>

          <View style={s.safetyCard}>
            <Text style={s.safetyTitle}>Training day reminders</Text>
            <Text style={s.safetyBody}>
              {dayNames
                ? `A quiet reminder on your training days (${dayNames}) that today's session is ready.`
                : "A quiet reminder on your training days that today's session is ready."}
            </Text>

            {/* The hour used to be hardcoded to 17:00, which is simply wrong for
                anyone who trains before work or late at night. */}
            <Text style={s.reminderLabel}>WHAT TIME?</Text>
            <View style={s.hourGrid}>
              {[5, 6, 7, 8, 9, 11, 12, 15, 16, 17, 18, 19, 20].map(h => {
                const label = h === 12 ? '12pm' : h < 12 ? `${h}am` : `${h - 12}pm`;
                const on = reminderHour === h;
                return (
                  <TouchableOpacity
                    key={h}
                    style={[s.hourChip, on && s.hourChipOn]}
                    onPress={() => setReminderHour(h)}
                    activeOpacity={0.7}
                  >
                    <Text style={[s.hourChipText, on && s.hourChipTextOn]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <TouchableOpacity style={[s.confirmBtn, { marginTop: 24 }]} onPress={() => choose(true)} activeOpacity={0.8}>
            <Text style={s.confirmBtnText}>Turn on notifications</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.reviseBtn} onPress={() => choose(false)}>
            <Text style={s.reviseBtnText}>Not now</Text>
          </TouchableOpacity>
          <View style={{ height: 40 }} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  if (stepIdx === SUMMARY_IDX) {
    return (
      <SafeAreaView style={s.root}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => setStepIdx(NOTIFY_IDX)} hitSlop={HIT}>
            <Text style={s.backText}>‹ Back</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={s.summaryContent}>
          <Text style={s.summaryHeadline}>Here's your profile.</Text>
          <Text style={s.summarySub}>Looks right? I'll build your program around this.</Text>

          <View style={s.summaryCard}>
            <SummaryRow label="Days per week"  value={`${answers.daysPerWeek} days`} />
            <SummaryRow label="Training days"  value={formatTrainingDays(answers.trainingDays)} />
            <SummaryRow label="Split"          value={SUMMARY_LABELS.splitType[answers.splitType]   ?? answers.splitType} />
            <SummaryRow label="Goal"           value={SUMMARY_LABELS.goal[answers.goal]              ?? answers.goal} />
            <SummaryRow label="Experience"     value={SUMMARY_LABELS.experience[answers.experience]  ?? answers.experience} />
            <SummaryRow label="Session length" value={answers.sessionMinutes ? `${answers.sessionMinutes} min` : '—'} />
            <SummaryRow
              label="About you"
              value={[
                about.age ? `${about.age} yrs` : null,
                about.sex ? (about.sex === 'male' ? 'M' : 'F') : null,
                about.bodyweight ? `${about.bodyweight} lbs` : null,
              ].filter(Boolean).join(' · ') || 'Skipped'}
            />
            <SummaryRow label="Equipment"      value={`${SUMMARY_LABELS.equipment[answers.equipment] ?? answers.equipment} · ${ownedItems.size} items`} />
            <SummaryRow
              label="Limitations"
              value={injurySet.size === 0
                ? 'None'
                : INJURY_OPTIONS.filter(o => injurySet.has(o.value)).map(o => o.label).join(', ')}
            />
            <SummaryRow
              label="Baselines"
              value={[
                baselines.squat    ? `S ${baselines.squat}`    : null,
                baselines.bench    ? `B ${baselines.bench}`    : null,
                baselines.deadlift ? `D ${baselines.deadlift}` : null,
              ].filter(Boolean).join(' · ') || 'Skipped'}
              isLast
            />
          </View>

          <TouchableOpacity
            style={[s.confirmBtn, saving && s.confirmBtnDisabled]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.8}
          >
            {saving
              ? <ActivityIndicator color="#000" />
              : <Text style={s.confirmBtnText}>Build my program →</Text>
            }
          </TouchableOpacity>

          <TouchableOpacity style={s.reviseBtn} onPress={() => setStepIdx(0)}>
            <Text style={s.reviseBtnText}>Start over</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Shared header for custom steps ────────────────────────────────────────
  function StepHeader({ idx }: { idx: number }) {
    return (
      <View style={s.header}>
        <TouchableOpacity onPress={() => setStepIdx(idx - 1)} hitSlop={HIT}>
          <Text style={s.backText}>‹ Back</Text>
        </TouchableOpacity>
        <View style={s.dotsRow}>
          {Array.from({ length: TOTAL_STEPS }, (_, i) => (
            <View key={i} style={[s.dot, i === idx && s.dotActive, i < idx && s.dotDone]} />
          ))}
        </View>
        <View style={{ width: 50 }} />
      </View>
    );
  }

  // ── Equipment grid (step 7) ───────────────────────────────────────────────
  if (stepIdx === EQUIP_IDX) {
    const canContinue = ownedItems.size > 0 || answers.equipment === 'bodyweight';
    return (
      <SafeAreaView style={s.root}>
        <StepHeader idx={EQUIP_IDX} />
        <ScrollView contentContainerStyle={s.questionContent} showsVerticalScrollIndicator={false}>
          <View style={s.questionBlock}>
            <Text style={s.stepCount}>Question {EQUIP_IDX + 1} of {TOTAL_STEPS}</Text>
            <Text style={s.headline}>Confirm your{'\n'}equipment.</Text>
            <Text style={s.subheadline}>
              I pre-checked what's typical for your setup. Uncheck anything you don't have — I'll never program around missing gear.
            </Text>
          </View>

          {gapNote && (
            <View style={s.gapWarn}>
              <Text style={s.gapWarnText}>{gapNote}</Text>
            </View>
          )}

          {EQUIP_SECTIONS.map(section => (
            <View key={section.key} style={s.equipSection}>
              <Text style={s.equipSectionTitle}>{section.title}</Text>
              <View style={s.equipGrid}>
                {EQUIPMENT_CATALOG.filter(i => i.category === section.key).map(item => {
                  const on = ownedItems.has(item.id);
                  return (
                    <TouchableOpacity
                      key={item.id}
                      style={[s.equipCard, on && s.equipCardOn]}
                      onPress={() => toggleItem(item.id)}
                      activeOpacity={0.7}
                    >
                      <View style={[s.equipCheck, on && s.equipCheckOn]}>
                        {on && <Text style={s.equipCheckMark}>✓</Text>}
                      </View>
                      <Text style={[s.equipLabel, on && s.equipLabelOn]}>{item.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ))}

          <TouchableOpacity
            style={[s.confirmBtn, !canContinue && s.confirmBtnDisabled, { marginTop: 24 }]}
            onPress={() => { if (canContinue) setStepIdx(INJURY_IDX); }}
            activeOpacity={0.8}
          >
            <Text style={s.confirmBtnText}>Continue →</Text>
          </TouchableOpacity>
          <View style={{ height: 40 }} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Injuries (step 8) ─────────────────────────────────────────────────────
  if (stepIdx === INJURY_IDX) {
    return (
      <SafeAreaView style={s.root}>
        <StepHeader idx={INJURY_IDX} />
        <ScrollView contentContainerStyle={s.questionContent} showsVerticalScrollIndicator={false}>
          <View style={s.questionBlock}>
            <Text style={s.stepCount}>Question {INJURY_IDX + 1} of {TOTAL_STEPS}</Text>
            <Text style={s.headline}>Anything I should{'\n'}work around?</Text>
            <Text style={s.subheadline}>
              I'll avoid movements that load these areas and pick joint-friendly variations instead. This isn't medical advice — see a professional for pain that persists.
            </Text>
          </View>

          <TouchableOpacity
            style={[s.optionCard, injurySet.size === 0 && s.optionCardSelected]}
            onPress={() => setAnswers(prev => ({ ...prev, injuries: '' }))}
            activeOpacity={0.75}
          >
            <View style={s.optionCardInner}>
              <Text style={[s.optionLabel, injurySet.size === 0 && s.optionLabelSelected]}>
                No limitations
              </Text>
            </View>
          </TouchableOpacity>

          <View style={s.injuryGrid}>
            {INJURY_OPTIONS.map(opt => {
              const on = injurySet.has(opt.value);
              return (
                <TouchableOpacity
                  key={opt.value}
                  style={[s.injuryChip, on && s.injuryChipOn]}
                  onPress={() => toggleInjury(opt.value)}
                  activeOpacity={0.7}
                >
                  <Text style={[s.injuryChipText, on && s.injuryChipTextOn]}>{opt.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={[s.confirmBtn, { marginTop: 32 }]}
            onPress={() => setStepIdx(ABOUT_IDX)}
            activeOpacity={0.8}
          >
            <Text style={s.confirmBtnText}>Continue →</Text>
          </TouchableOpacity>
          <View style={{ height: 40 }} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── About you (step 9) — all optional, each field does real work ─────────
  if (stepIdx === ABOUT_IDX) {
    return (
      <SafeAreaView style={s.root}>
        <StepHeader idx={ABOUT_IDX} />
        <ScrollView contentContainerStyle={s.questionContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={s.questionBlock}>
            <Text style={s.stepCount}>Question {ABOUT_IDX + 1} of {TOTAL_STEPS}</Text>
            <Text style={s.headline}>A little about you.</Text>
            <Text style={s.subheadline}>
              All optional. Age tunes your rest periods, sex sets your default bar for plate math, and bodyweight unlocks strength milestones.
            </Text>
          </View>

          <View style={s.baselineRow}>
            <Text style={s.baselineLabel}>Age</Text>
            <View style={s.baselineInputWrap}>
              <TextInput
                style={s.baselineInput}
                value={about.age}
                onChangeText={v => setAbout(prev => ({ ...prev, age: v }))}
                placeholder="—"
                placeholderTextColor="#444"
                keyboardType="number-pad"
                returnKeyType="done"
              />
              <Text style={s.baselineUnit}>yrs</Text>
            </View>
          </View>

          <View style={s.baselineRow}>
            <Text style={s.baselineLabel}>Bodyweight</Text>
            <View style={s.baselineInputWrap}>
              <TextInput
                style={s.baselineInput}
                value={about.bodyweight}
                onChangeText={v => setAbout(prev => ({ ...prev, bodyweight: v }))}
                placeholder="—"
                placeholderTextColor="#444"
                keyboardType="decimal-pad"
                returnKeyType="done"
              />
              <Text style={s.baselineUnit}>lbs</Text>
            </View>
          </View>

          <View style={s.injuryGrid}>
            {[
              { value: 'male',   label: 'Male' },
              { value: 'female', label: 'Female' },
              { value: '',       label: 'Prefer not to say' },
            ].map(opt => {
              const on = about.sex === opt.value;
              return (
                <TouchableOpacity
                  key={opt.label}
                  style={[s.injuryChip, on && s.sexChipOn]}
                  onPress={() => setAbout(prev => ({ ...prev, sex: opt.value }))}
                  activeOpacity={0.7}
                >
                  <Text style={[s.injuryChipText, on && s.sexChipTextOn]}>{opt.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={[s.confirmBtn, { marginTop: 32 }]}
            onPress={() => setStepIdx(BASELINE_IDX)}
            activeOpacity={0.8}
          >
            <Text style={s.confirmBtnText}>Continue →</Text>
          </TouchableOpacity>
          <View style={{ height: 40 }} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Strength baselines ────────────────────────────────────────────────────
  if (stepIdx === BASELINE_IDX) {
    const rows: Array<{ key: 'squat' | 'bench' | 'deadlift'; label: string }> = [
      { key: 'squat',    label: 'Squat' },
      { key: 'bench',    label: 'Bench Press' },
      { key: 'deadlift', label: 'Deadlift' },
    ];
    return (
      <SafeAreaView style={s.root}>
        <StepHeader idx={BASELINE_IDX} />
        <ScrollView contentContainerStyle={s.questionContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={s.questionBlock}>
            <Text style={s.stepCount}>Question {BASELINE_IDX + 1} of {TOTAL_STEPS}</Text>
            <Text style={s.headline}>Know your rough{'\n'}working weights?</Text>
            <Text style={s.subheadline}>
              The weight you'd use for a solid set of 8. I'll use it to pre-fill your first sessions. Skip anything you're not sure about.
            </Text>
          </View>

          {rows.map(row => (
            <View key={row.key} style={s.baselineRow}>
              <Text style={s.baselineLabel}>{row.label}</Text>
              <View style={s.baselineInputWrap}>
                <TextInput
                  style={s.baselineInput}
                  value={baselines[row.key]}
                  onChangeText={v => setBaselines(prev => ({ ...prev, [row.key]: v }))}
                  placeholder="—"
                  placeholderTextColor="#444"
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                />
                <Text style={s.baselineUnit}>lbs</Text>
              </View>
            </View>
          ))}

          <TouchableOpacity
            style={[s.confirmBtn, { marginTop: 32 }]}
            onPress={() => setStepIdx(DAY_PICKER_IDX)}
            activeOpacity={0.8}
          >
            <Text style={s.confirmBtnText}>Continue →</Text>
          </TouchableOpacity>
          <View style={{ height: 40 }} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Day picker ────────────────────────────────────────────────────────────
  if (stepIdx === DAY_PICKER_IDX) {
    const countOk = selectedDaySet.size === daysNeeded;
    return (
      <SafeAreaView style={s.root}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => setStepIdx(DAY_PICKER_IDX - 1)} hitSlop={HIT}>
            <Text style={s.backText}>‹ Back</Text>
          </TouchableOpacity>
          <View style={s.dotsRow}>
            {Array.from({ length: TOTAL_STEPS }, (_, i) => (
              <View
                key={i}
                style={[s.dot, i === DAY_PICKER_IDX && s.dotActive, i < DAY_PICKER_IDX && s.dotDone]}
              />
            ))}
          </View>
          <View style={{ width: 50 }} />
        </View>

        <ScrollView contentContainerStyle={s.questionContent} showsVerticalScrollIndicator={false}>
          <View style={s.questionBlock}>
            <Text style={s.stepCount}>Question {DAY_PICKER_IDX + 1} of {TOTAL_STEPS}</Text>
            <Text style={s.headline}>Which days do you{'\n'}usually train?</Text>
            <Text style={s.subheadline}>
              Pick {daysNeeded} days.{'\n'}
              Train off-schedule anytime — these are just your default nudge.
            </Text>
          </View>

          <View style={s.dayRow}>
            {DAY_LABELS.map((label, idx) => {
              const isSelected = selectedDaySet.has(idx);
              const isFull     = !isSelected && selectedDaySet.size >= daysNeeded;
              return (
                <TouchableOpacity
                  key={idx}
                  style={[s.dayBtn, isSelected && s.dayBtnSelected, isFull && s.dayBtnDisabled]}
                  onPress={() => toggleDay(idx)}
                  activeOpacity={0.7}
                >
                  <Text style={[s.dayBtnText, isSelected && s.dayBtnTextSelected]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={s.dayCount}>{selectedDaySet.size} of {daysNeeded} selected</Text>

          <TouchableOpacity
            style={[s.confirmBtn, !countOk && s.confirmBtnDisabled, { marginTop: 32 }]}
            onPress={() => { if (countOk) setStepIdx(SAFETY_IDX); }}
            activeOpacity={0.8}
          >
            <Text style={s.confirmBtnText}>Continue →</Text>
          </TouchableOpacity>

          <View style={{ height: 40 }} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Question screens (steps 0–4) ──────────────────────────────────────────
  const step     = STEPS[stepIdx];
  const selected = answers[step.field];

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        {stepIdx > 0 ? (
          <TouchableOpacity onPress={() => setStepIdx(i => i - 1)} hitSlop={HIT}>
            <Text style={s.backText}>‹ Back</Text>
          </TouchableOpacity>
        ) : (
          <View style={{ width: 50 }} />
        )}
        <View style={s.dotsRow}>
          {Array.from({ length: TOTAL_STEPS }, (_, i) => (
            <View
              key={i}
              style={[s.dot, i === stepIdx && s.dotActive, i < stepIdx && s.dotDone]}
            />
          ))}
        </View>
        <View style={{ width: 50 }} />
      </View>

      <ScrollView contentContainerStyle={s.questionContent} showsVerticalScrollIndicator={false}>
        <View style={s.questionBlock}>
          <Text style={s.stepCount}>Question {stepIdx + 1} of {TOTAL_STEPS}</Text>
          <Text style={s.headline}>{step.headline}</Text>
          {step.subheadline && <Text style={s.subheadline}>{step.subheadline}</Text>}
        </View>

        <View style={s.optionsBlock}>
          {step.options.map(opt => {
            const isSelected = selected === opt.value;
            return (
              <TouchableOpacity
                key={opt.value}
                style={[s.optionCard, isSelected && s.optionCardSelected]}
                onPress={() => handleSelect(step.field, opt.value)}
                activeOpacity={0.75}
              >
                <View style={s.optionCardInner}>
                  <Text style={[s.optionLabel, isSelected && s.optionLabelSelected]}>
                    {opt.label}
                  </Text>
                  {opt.sublabel && (
                    <Text style={[s.optionSublabel, isSelected && s.optionSublabelSelected]}>
                      {opt.sublabel}
                    </Text>
                  )}
                </View>
                <View style={[s.optionCheck, isSelected && s.optionCheckSelected]}>
                  {isSelected && <Text style={s.optionCheckMark}>✓</Text>}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function SummaryRow({ label, value, isLast }: { label: string; value: string; isLast?: boolean }) {
  const s = useThemedStyles(makeStyles);
  return (
    <View style={[s.summaryRow, !isLast && s.summaryRowBorder]}>
      <Text style={s.summaryLabel}>{label}</Text>
      <Text style={s.summaryValue}>{value}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const HIT = { top: 12, bottom: 12, left: 12, right: 12 };


const makeStyles = (C: UiPalette) => StyleSheet.create({
  root: { flex: 1, backgroundColor: C.BG },

  header:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8 },
  backText:  { color: C.GREEN, fontSize: 17 },
  dotsRow:   { flexDirection: 'row', gap: 6, alignItems: 'center' },
  dot:       { width: 6, height: 6, borderRadius: 3, backgroundColor: C.BORDER },
  dotActive: { width: 18, backgroundColor: C.GREEN },
  dotDone:   { backgroundColor: C.DIM },

  questionContent: { paddingHorizontal: 24, paddingTop: 16 },
  questionBlock:   { marginBottom: 36 },
  stepCount:       { color: C.DIM2, fontSize: 12, fontWeight: '600', fontFamily: 'Archivo_600SemiBold', letterSpacing: 1, marginBottom: 14 },
  headline:        { color: C.TEXT, fontSize: 30, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', lineHeight: 38, marginBottom: 10 },
  subheadline:     { color: C.DIM2, fontSize: 15, lineHeight: 22 },

  optionsBlock: { gap: 10 },
  optionCard: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: C.SURF, borderRadius: 14,
    padding: 18, borderWidth: 1, borderColor: C.BORDER,
  },
  optionCardSelected:     { backgroundColor: C.GREEN_BG, borderColor: C.GREEN },
  optionCardInner:        { flex: 1 },
  optionLabel:            { color: C.TEXT, fontSize: 17, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginBottom: 2 },
  optionLabelSelected:    { color: C.GREEN },
  optionSublabel:         { color: C.DIM2, fontSize: 13, lineHeight: 18 },
  optionSublabelSelected: { color: C.GREEN + 'aa' },
  optionCheck:            { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.BORDER, alignItems: 'center', justifyContent: 'center', marginLeft: 12 },
  optionCheckSelected:    { borderColor: C.GREEN, backgroundColor: C.GREEN },
  optionCheckMark:        { color: C.ON_ACCENT, fontSize: 13, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },

  // Day picker
  dayRow:             { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  dayBtn:             { width: 42, height: 52, borderRadius: 12, backgroundColor: C.SURF, borderWidth: 1, borderColor: C.BORDER, alignItems: 'center', justifyContent: 'center' },
  dayBtnSelected:     { backgroundColor: C.GREEN_BG, borderColor: C.GREEN },
  dayBtnDisabled:     { opacity: 0.35 },
  dayBtnText:         { color: C.DIM2, fontSize: 12, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  dayBtnTextSelected: { color: C.GREEN },
  dayCount:           { color: C.DIM2, fontSize: 13, textAlign: 'center', marginTop: 16 },

  // Summary
  summaryContent:   { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 40 },
  summaryHeadline:  { color: C.TEXT, fontSize: 30, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', marginBottom: 8 },
  summarySub:       { color: C.DIM2, fontSize: 15, lineHeight: 22, marginBottom: 28 },
  summaryCard:      { backgroundColor: C.SURF, borderRadius: 16, borderWidth: 1, borderColor: C.BORDER, marginBottom: 28, overflow: 'hidden' },
  summaryRow:       { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 15 },
  summaryRowBorder: { borderBottomWidth: 1, borderBottomColor: C.BORDER },
  summaryLabel:     { color: C.DIM2, fontSize: 13, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  summaryValue:     { color: C.TEXT, fontSize: 15, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', textAlign: 'right', flex: 1, marginLeft: 16 },

  confirmBtn:         { backgroundColor: C.GREEN, borderRadius: 14, paddingVertical: 18, alignItems: 'center' },
  confirmBtnDisabled: { opacity: 0.35 },
  confirmBtnText:     { color: C.ON_ACCENT, fontSize: 17, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },

  safetyCard:  { backgroundColor: C.SURF, borderRadius: 16, borderWidth: 1, borderColor: C.BORDER, padding: 18, marginBottom: 12 },
  safetyTitle: { color: C.TEXT, fontSize: 16, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginBottom: 8 },
  safetyBody:  { color: C.DIM2, fontSize: 14, lineHeight: 21 },

  reviseBtn:     { marginTop: 14, alignItems: 'center', paddingVertical: 12 },
  reviseBtnText: { color: C.DIM, fontSize: 14 },

  // Equipment grid
  gapWarn: {
    borderWidth: 1, borderColor: C.BORDER, borderRadius: 8,
    padding: 14, marginBottom: 18,
  },
  gapWarnText: { color: C.DIM2, fontSize: 13, lineHeight: 19 },
  reminderLabel: {
    color: C.DIM, fontSize: 10, letterSpacing: 1.2, marginTop: 18, marginBottom: 9,
    fontFamily: 'Archivo_800ExtraBold',
  },
  hourGrid:   { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  hourChip: {
    paddingHorizontal: 12, height: 34, justifyContent: 'center',
    borderRadius: 999, borderWidth: 1, borderColor: C.BORDER,
  },
  hourChipOn:      { borderColor: C.GREEN, backgroundColor: C.GREEN_BG },
  hourChipText:    { color: C.DIM2, fontSize: 13, fontFamily: 'Archivo_600SemiBold' },
  hourChipTextOn:  { color: C.GREEN },
  equipSection:      { marginBottom: 22 },
  equipSectionTitle: { color: C.DIM2, fontSize: 12, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 10 },
  equipGrid:         { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  equipCard: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: C.SURF, borderRadius: 12,
    paddingVertical: 12, paddingHorizontal: 12,
    borderWidth: 1, borderColor: C.BORDER,
    width: '48%', flexGrow: 1,
  },
  equipCardOn:   { backgroundColor: C.GREEN_BG, borderColor: C.GREEN_BD },
  equipCheck:    { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.BORDER, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  equipCheckOn:  { borderColor: C.GREEN, backgroundColor: C.GREEN },
  equipCheckMark:{ color: C.ON_ACCENT, fontSize: 11, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold' },
  equipLabel:    { color: C.DIM2, fontSize: 13, fontWeight: '600', fontFamily: 'Archivo_600SemiBold', flexShrink: 1 },
  equipLabelOn:  { color: C.TEXT },

  // Injury chips
  injuryGrid:        { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  injuryChip:        { paddingVertical: 12, paddingHorizontal: 20, borderRadius: 24, backgroundColor: C.SURF, borderWidth: 1, borderColor: C.BORDER },
  injuryChipOn:      { backgroundColor: '#f59e0b18', borderColor: '#f59e0b88' },
  injuryChipText:    { color: C.DIM2, fontSize: 14, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  injuryChipTextOn:  { color: '#f59e0b' },
  sexChipOn:         { backgroundColor: C.GREEN_BG, borderColor: C.GREEN_BD },
  sexChipTextOn:     { color: C.GREEN },

  // Baseline inputs
  baselineRow:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.SURF, borderRadius: 14, borderWidth: 1, borderColor: C.BORDER, paddingHorizontal: 18, paddingVertical: 8, marginBottom: 10 },
  baselineLabel:     { color: C.TEXT, fontSize: 16, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  baselineInputWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  baselineInput:     { color: C.TEXT, fontSize: 18, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', minWidth: 70, textAlign: 'right', paddingVertical: 10 },
  baselineUnit:      { color: C.DIM2, fontSize: 13 },
});
