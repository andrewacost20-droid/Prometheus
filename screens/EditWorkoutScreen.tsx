import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, ScrollView, TextInput, TouchableOpacity,
  Modal, FlatList, KeyboardAvoidingView, Platform,
  StyleSheet, SafeAreaView, Alert, ActivityIndicator,
} from 'react-native';
import { getSessionDetail } from '../db/history';
import {
  updateSetActuals, addSetToExercise, removeSet,
  addExerciseToSession, removeExerciseFromSession,
  getAllVariations, VariationOption,
} from '../db/editWorkout';
import type { UiPalette } from '../theme';
import { usePalette, useThemedStyles } from '../useTheme';

// ---------------------------------------------------------------------------
// Local state shapes
// ---------------------------------------------------------------------------

interface EditSet {
  id: string;
  orderIndex: number;
  weight: string;  // string so TextInput can hold partial input
  reps: string;
}

interface EditExercise {
  id: string;              // exercisesInSession pk
  variationId: string;
  name: string;
  primaryMuscle: string;
  orderIndex: number;
  sets: EditSet[];
}

// ---------------------------------------------------------------------------
// Muscle → colour map (matches WorkoutScreen palette)
// ---------------------------------------------------------------------------

const MUSCLE_COLOR: Record<string, string> = {
  chest:      '#C46A52',
  back:       '#3b82f6',
  shoulders:  '#a855f7',
  biceps:     '#f97316',
  triceps:    '#f97316',
  quads:      '#eab308',
  hamstrings: '#eab308',
  glutes:     '#ec4899',
  calves:     '#14b8a6',
  abs:        '#06b6d4',
  traps:      '#8b5cf6',
  forearms:   '#f97316',
  full_body:  '#6b7280',
};

function muscleColor(m: string) { return MUSCLE_COLOR[m] ?? '#6b7280'; }

// ---------------------------------------------------------------------------
// EditWorkoutScreen
// ---------------------------------------------------------------------------

interface Props {
  sessionId: string;
  onDone: () => void;
}

export default function EditWorkoutScreen({ sessionId, onDone }: Props) {
  const C = usePalette();
  const s = useThemedStyles(makeStyles);
  const [loading, setLoading]         = useState(true);
  const [sessionName, setSessionName] = useState('');
  const [exercises, setExercises]     = useState<EditExercise[]>([]);
  const [showPicker, setShowPicker]   = useState(false);

  // ── Load session on mount ─────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const detail = await getSessionDetail(sessionId);
        if (!detail) { Alert.alert('Session not found'); onDone(); return; }

        setSessionName(detail.name);
        setExercises(
          detail.exercises.map(ex => ({
            id: ex.id,
            variationId: ex.variationId ?? '',
            name: ex.variationName,
            primaryMuscle: '',    // not in SessionDetail — looked up separately via picker color
            orderIndex: ex.orderIndex,
            sets: ex.sets
              .filter(s => s.actualWeight != null)
              .map(s => ({
                id: s.id,
                orderIndex: s.orderIndex,
                weight: String(s.actualWeight ?? 0),
                reps:   String(s.actualReps ?? 0),
              })),
          }))
        );
      } catch (e) {
        Alert.alert('Could not load session', String(e));
        onDone();
      } finally {
        setLoading(false);
      }
    })();
  }, [sessionId]);

  // ── Helpers ───────────────────────────────────────────────────────────────

  function patchSet(exId: string, setId: string, patch: Partial<EditSet>) {
    setExercises(prev => prev.map(ex =>
      ex.id !== exId ? ex : {
        ...ex,
        sets: ex.sets.map(s => s.id === setId ? { ...s, ...patch } : s),
      }
    ));
  }

  // Save a set's values to DB when the user leaves either input field
  async function handleSetBlur(exId: string, set: EditSet) {
    const w = parseFloat(set.weight) || 0;
    const r = parseInt(set.reps, 10) || 0;
    await updateSetActuals(set.id, w, r);
  }

  // ── Add / remove set ─────────────────────────────────────────────────────

  async function handleAddSet(ex: EditExercise) {
    const last = ex.sets[ex.sets.length - 1];
    const w = parseFloat(last?.weight ?? '0') || 0;
    const r = parseInt(last?.reps ?? '0', 10) || 0;
    const orderIndex = ex.sets.length;

    const setId = await addSetToExercise(ex.id, orderIndex, w, r);

    setExercises(prev => prev.map(e =>
      e.id !== ex.id ? e : {
        ...e,
        sets: [...e.sets, { id: setId, orderIndex, weight: String(w), reps: String(r) }],
      }
    ));
  }

  async function handleRemoveSet(ex: EditExercise, setId: string) {
    if (ex.sets.length === 1) {
      Alert.alert(
        'Remove last set?',
        'This will also remove the exercise from the session.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Remove', style: 'destructive', onPress: async () => {
            await removeExerciseFromSession(ex.id);
            setExercises(prev => prev.filter(e => e.id !== ex.id));
          }},
        ]
      );
      return;
    }
    await removeSet(setId);
    setExercises(prev => prev.map(e =>
      e.id !== ex.id ? e : {
        ...e,
        sets: e.sets
          .filter(s => s.id !== setId)
          .map((s, i) => ({ ...s, orderIndex: i })),
      }
    ));
  }

  // ── Add exercise from picker ──────────────────────────────────────────────

  async function handlePickVariation(v: VariationOption) {
    setShowPicker(false);
    const orderIndex = exercises.length;
    const { exerciseId, setId } = await addExerciseToSession(sessionId, v.id, orderIndex);

    setExercises(prev => [
      ...prev,
      {
        id: exerciseId,
        variationId: v.id,
        name: v.name,
        primaryMuscle: v.primaryMuscle,
        orderIndex,
        sets: [{ id: setId, orderIndex: 0, weight: '0', reps: '0' }],
      },
    ]);
  }

  // ── Render ────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <SafeAreaView style={s.root}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={C.GREEN} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.root}>
      {/* ── Header ── */}
      <View style={s.header}>
        <TouchableOpacity onPress={onDone} style={s.headerBtn} hitSlop={HIT}>
          <Text style={s.headerBack}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle} numberOfLines={1}>{sessionName}</Text>
        <TouchableOpacity onPress={onDone} style={s.headerBtn} hitSlop={HIT}>
          <Text style={s.headerDone}>Done</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          style={s.scroll}
          contentContainerStyle={s.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {exercises.map((ex, exIdx) => (
            <ExerciseEditBlock
              key={ex.id}
              ex={ex}
              isLast={exIdx === exercises.length - 1}
              onWeightChange={(setId, v) => patchSet(ex.id, setId, { weight: v })}
              onRepsChange={(setId, v)   => patchSet(ex.id, setId, { reps: v })}
              onBlur={(setId) => {
                const set = ex.sets.find(s => s.id === setId)!;
                handleSetBlur(ex.id, set);
              }}
              onAddSet={() => handleAddSet(ex)}
              onRemoveSet={(setId) => handleRemoveSet(ex, setId)}
            />
          ))}

          <TouchableOpacity style={s.addExBtn} onPress={() => setShowPicker(true)}>
            <Text style={s.addExBtnText}>+ Add Exercise</Text>
          </TouchableOpacity>

          <View style={{ height: 60 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── Exercise picker modal ── */}
      <ExercisePicker
        visible={showPicker}
        onClose={() => setShowPicker(false)}
        onSelect={handlePickVariation}
        alreadyAdded={exercises.map(e => e.variationId)}
      />
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// ExerciseEditBlock
// ---------------------------------------------------------------------------

interface ExerciseEditBlockProps {
  ex: EditExercise;
  isLast: boolean;
  onWeightChange: (setId: string, v: string) => void;
  onRepsChange:   (setId: string, v: string) => void;
  onBlur:         (setId: string) => void;
  onAddSet:       () => void;
  onRemoveSet:    (setId: string) => void;
}

function ExerciseEditBlock({
  ex, isLast,
  onWeightChange, onRepsChange, onBlur,
  onAddSet, onRemoveSet,
}: ExerciseEditBlockProps) {
  const s = useThemedStyles(makeStyles);
  const color = muscleColor(ex.primaryMuscle);

  return (
    <View style={[s.exCard, !isLast && { marginBottom: 12 }]}>
      {/* Exercise name + muscle */}
      <View style={s.exCardHeader}>
        <Text style={s.exCardName}>{ex.name}</Text>
        {ex.primaryMuscle ? (
          <View style={[s.muscleChip, { backgroundColor: color + '28' }]}>
            <Text style={[s.muscleChipText, { color }]}>{ex.primaryMuscle.toUpperCase()}</Text>
          </View>
        ) : null}
      </View>

      {/* Column headers */}
      <View style={s.colRow}>
        <Text style={[s.colHeader, { width: 28 }]}>SET</Text>
        <Text style={[s.colHeader, { flex: 1 }]}>WEIGHT (lbs)</Text>
        <Text style={[s.colHeader, { width: 16, textAlign: 'center' }]}> </Text>
        <Text style={[s.colHeader, { width: 64, textAlign: 'center' }]}>REPS</Text>
        <View style={{ width: 32 }} />
      </View>

      {/* Set rows */}
      {ex.sets.map((set, i) => (
        <View key={set.id} style={s.setRow}>
          <Text style={s.setNum}>{i + 1}</Text>

          <TextInput
            style={s.setInput}
            value={set.weight}
            onChangeText={v => onWeightChange(set.id, v)}
            onBlur={() => onBlur(set.id)}
            keyboardType="decimal-pad"
            selectTextOnFocus
            returnKeyType="done"
          />

          <Text style={s.setX}>×</Text>

          <TextInput
            style={[s.setInput, { width: 64 }]}
            value={set.reps}
            onChangeText={v => onRepsChange(set.id, v)}
            onBlur={() => onBlur(set.id)}
            keyboardType="number-pad"
            selectTextOnFocus
            returnKeyType="done"
          />

          <TouchableOpacity
            style={s.removeSetBtn}
            onPress={() => onRemoveSet(set.id)}
            hitSlop={HIT}
          >
            <Text style={s.removeSetIcon}>−</Text>
          </TouchableOpacity>
        </View>
      ))}

      {/* Add set */}
      <TouchableOpacity style={s.addSetRow} onPress={onAddSet}>
        <Text style={s.addSetText}>+ Add Set</Text>
      </TouchableOpacity>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Exercise picker
// ---------------------------------------------------------------------------

interface ExercisePickerProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (v: VariationOption) => void;
  alreadyAdded: string[];
}

function ExercisePicker({ visible, onClose, onSelect, alreadyAdded }: ExercisePickerProps) {
  const C = usePalette();
  const s = useThemedStyles(makeStyles);
  const [allVariations, setAllVariations] = useState<VariationOption[]>([]);
  const [query, setQuery] = useState('');
  const [loadingLib, setLoadingLib] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setLoadingLib(true);
    getAllVariations()
      .then(setAllVariations)
      .finally(() => setLoadingLib(false));
  }, [visible]);

  const filtered = query.trim().length === 0
    ? allVariations
    : allVariations.filter(v =>
        v.name.toLowerCase().includes(query.toLowerCase()) ||
        v.primaryMuscle.toLowerCase().includes(query.toLowerCase())
      );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet">
      <SafeAreaView style={s.pickerRoot}>
        {/* Picker header */}
        <View style={s.pickerHeader}>
          <Text style={s.pickerTitle}>Add Exercise</Text>
          <TouchableOpacity onPress={onClose} hitSlop={HIT}>
            <Text style={s.pickerClose}>Cancel</Text>
          </TouchableOpacity>
        </View>

        {/* Search */}
        <View style={s.searchRow}>
          <TextInput
            style={s.searchInput}
            placeholder="Search exercises or muscle…"
            placeholderTextColor="#444"
            value={query}
            onChangeText={setQuery}
            autoFocus
            clearButtonMode="while-editing"
          />
        </View>

        {loadingLib ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color={C.GREEN} />
          </View>
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={item => item.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 40 }}
            renderItem={({ item }) => {
              const added = alreadyAdded.includes(item.id);
              const color = muscleColor(item.primaryMuscle);
              return (
                <TouchableOpacity
                  style={[s.pickerRow, added && s.pickerRowAdded]}
                  onPress={() => !added && onSelect(item)}
                  activeOpacity={added ? 1 : 0.7}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[s.pickerRowName, added && s.pickerRowNameAdded]}>
                      {item.name}
                    </Text>
                    <Text style={[s.pickerRowMuscle, { color }]}>
                      {item.primaryMuscle.toUpperCase()}
                    </Text>
                  </View>
                  {added && <Text style={s.pickerRowCheck}>✓</Text>}
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <Text style={s.pickerEmpty}>No exercises match "{query}"</Text>
            }
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Constants & styles
// ---------------------------------------------------------------------------

const HIT = { top: 10, bottom: 10, left: 10, right: 10 };


const makeStyles = (C: UiPalette) => StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.BG },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 8 },

  // Header
  header:      { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.BORDER },
  headerBtn:   { minWidth: 60 },
  headerBack:  { color: C.GREEN, fontSize: 16 },
  headerTitle: { flex: 1, color: C.TEXT, fontSize: 15, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', textAlign: 'center' },
  headerDone:  { color: C.GREEN, fontSize: 16, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', textAlign: 'right' },

  // Exercise card
  exCard:       { backgroundColor: C.SURF, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: C.BORDER },
  exCardHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 14 },
  exCardName:   { color: C.TEXT, fontSize: 17, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', flex: 1, lineHeight: 22 },
  muscleChip:   { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 20, flexShrink: 0 },
  muscleChipText: { fontSize: 10, fontWeight: '800', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 0.6 },

  // Column headers
  colRow:    { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  colHeader: { color: C.DIM, fontSize: 9, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 1.2 },

  // Set row
  setRow:      { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  setNum:      { color: C.DIM, fontSize: 13, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', width: 28, textAlign: 'center' },
  setInput:    { flex: 1, backgroundColor: C.SURF2, borderRadius: 8, borderWidth: 1, borderColor: C.BORDER, color: C.TEXT, fontSize: 16, fontWeight: '600', fontFamily: 'Archivo_600SemiBold', paddingHorizontal: 10, paddingVertical: 10, textAlign: 'center', minWidth: 0 },
  setX:        { color: C.DIM, fontSize: 14, width: 16, textAlign: 'center' },
  removeSetBtn:{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: C.RED + '18', borderRadius: 8 },
  removeSetIcon:{ color: C.RED, fontSize: 20, lineHeight: 22, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },

  // Add set
  addSetRow:  { marginTop: 10, paddingVertical: 11, alignItems: 'center', borderRadius: 8, borderWidth: 1, borderColor: C.BORDER, borderStyle: 'dashed' },
  addSetText: { color: C.DIM, fontSize: 13, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },

  // Add exercise button
  addExBtn:     { marginTop: 16, paddingVertical: 16, alignItems: 'center', borderRadius: 12, borderWidth: 1, borderColor: C.GREEN + '55', borderStyle: 'dashed' },
  addExBtnText: { color: C.GREEN, fontSize: 15, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },

  // Exercise picker modal
  pickerRoot:   { flex: 1, backgroundColor: C.BG },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.BORDER },
  pickerTitle:  { color: C.TEXT, fontSize: 18, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold' },
  pickerClose:  { color: C.DIM2, fontSize: 16 },

  searchRow:   { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.BORDER },
  searchInput: { backgroundColor: C.SURF2, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, color: C.TEXT, fontSize: 15, borderWidth: 1, borderColor: C.BORDER },

  pickerRow:          { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.BORDER },
  pickerRowAdded:     { opacity: 0.4 },
  pickerRowName:      { color: C.TEXT, fontSize: 15, fontWeight: '500', marginBottom: 2 },
  pickerRowNameAdded: { color: C.DIM2 },
  pickerRowMuscle:    { fontSize: 10, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', letterSpacing: 0.8 },
  pickerRowCheck:     { color: C.GREEN, fontSize: 16, fontWeight: '700', fontFamily: 'Archivo_800ExtraBold', marginLeft: 8 },

  pickerEmpty: { color: C.DIM, textAlign: 'center', marginTop: 40, fontSize: 14 },
});
