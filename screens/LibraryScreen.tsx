import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet, SafeAreaView,
  ActivityIndicator, Modal, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  browseLibrary, getMovementOptions, addCustomExercise, deleteCustomExercise,
  type LibraryEntry, type MovementOption,
} from '../db/library';
import { itemsForProfile } from '../db/equipmentCatalog';
import type { UserProfile } from '../db/profile';
import type { UiPalette } from '../theme';
import { usePalette, useThemedStyles } from '../useTheme';

/**
 * Browse every exercise the app knows, and add your own.
 *
 * Two gaps this closes. The user could previously only see what the coach had
 * programmed — no way to look anything up. And there was no way to add a machine
 * the library doesn't list, which left anyone with unusual gym equipment stuck.
 *
 * Unavailable exercises are shown greyed rather than hidden: "this exists but
 * needs a cable machine" is useful, and hiding them makes the library look far
 * thinner than it is.
 */

const EQUIPMENT_CHOICES = [
  { id: 'barbell',    label: 'Barbell' },
  { id: 'dumbbell',   label: 'Dumbbell' },
  { id: 'machine',    label: 'Machine' },
  { id: 'cable',      label: 'Cable' },
  { id: 'bodyweight', label: 'Bodyweight' },
];

interface Props {
  profile: UserProfile;
  onBack: () => void;
  onOpenExercise: (variationId: string) => void;
}

export default function LibraryScreen({ profile, onBack, onOpenExercise }: Props) {
  const C = usePalette();
  const s = useThemedStyles(makeStyles);

  const [all, setAll]         = useState<LibraryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery]     = useState('');
  const [muscle, setMuscle]   = useState<string | null>(null);
  const [onlyMine, setOnlyMine]   = useState(false);
  const [onlyAvail, setOnlyAvail] = useState(true);

  // Add-custom sheet
  const [addOpen, setAddOpen]   = useState(false);
  const [movements, setMovements] = useState<MovementOption[]>([]);
  const [newName, setNewName]   = useState('');
  const [newMv, setNewMv]       = useState<string | null>(null);
  const [newEq, setNewEq]       = useState('machine');
  const [saving, setSaving]     = useState(false);

  const owned = useMemo(
    () => itemsForProfile(profile.equipment ?? '', profile.equipmentItems),
    [profile.equipment, profile.equipmentItems],
  );

  async function reload() {
    setAll(await browseLibrary(owned));
  }

  useEffect(() => {
    (async () => {
      try {
        await reload();
        setMovements(await getMovementOptions());
      } finally { setLoading(false); }
    })();
  }, []);

  const muscles = useMemo(
    () => [...new Set(all.map(e => e.muscle))].filter(Boolean).sort(),
    [all],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter(e =>
      (!onlyAvail || e.available) &&
      (!onlyMine  || e.isCustom) &&
      (!muscle    || e.muscle === muscle) &&
      (q.length === 0 || e.name.toLowerCase().includes(q))
    );
  }, [all, query, muscle, onlyMine, onlyAvail]);

  async function handleAdd() {
    if (!newMv || newName.trim().length === 0) return;
    setSaving(true);
    try {
      await addCustomExercise({
        name: newName, movementId: newMv, equipment: newEq, isBilateral: true,
      });
      setAddOpen(false);
      setNewName(''); setNewMv(null); setNewEq('machine');
      await reload();
    } catch (e) {
      Alert.alert('Could not add that', String(e instanceof Error ? e.message : e));
    } finally { setSaving(false); }
  }

  function handleDelete(entry: LibraryEntry) {
    Alert.alert(
      `Delete "${entry.name}"?`,
      'This only removes your custom exercise, not any workout history.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive',
          onPress: async () => {
            const res = await deleteCustomExercise(entry.variationId);
            if (!res.ok) Alert.alert('Kept it', res.reason ?? 'Could not delete.');
            else await reload();
          },
        },
      ],
    );
  }

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} style={s.headerBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Ionicons name="chevron-back" size={22} color={C.GREEN} />
          <Text style={s.backText}>Back</Text>
        </TouchableOpacity>
        <Text style={s.headerTitle}>EXERCISES</Text>
        <TouchableOpacity onPress={() => setAddOpen(true)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Ionicons name="add" size={26} color={C.GREEN} />
        </TouchableOpacity>
      </View>

      <View style={s.searchWrap}>
        <Ionicons name="search" size={16} color={C.DIM} />
        <TextInput
          style={s.search}
          value={query}
          onChangeText={setQuery}
          placeholder="Search exercises"
          placeholderTextColor={C.DIM}
          autoCorrect={false}
          returnKeyType="search"
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close-circle" size={16} color={C.DIM} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipRow} contentContainerStyle={s.chipRowContent}>
        <Chip s={s} label="My gear" active={onlyAvail} onPress={() => setOnlyAvail(v => !v)} />
        <Chip s={s} label="Mine"    active={onlyMine}  onPress={() => setOnlyMine(v => !v)} />
        <View style={s.chipDiv} />
        {muscles.map(m => (
          <Chip key={m} s={s} label={m} active={muscle === m} onPress={() => setMuscle(muscle === m ? null : m)} />
        ))}
      </ScrollView>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.GREEN} /></View>
      ) : (
        <ScrollView contentContainerStyle={s.listContent} showsVerticalScrollIndicator={false}>
          <Text style={s.count}>
            {shown.length} exercise{shown.length === 1 ? '' : 's'}
            {onlyAvail ? ' you can do' : ' in the library'}
          </Text>

          {shown.length === 0 && (
            <Text style={s.emptyBody}>
              Nothing matches. Try turning off "My gear" to see everything, or add your own with the + button.
            </Text>
          )}

          {shown.map(e => (
            <TouchableOpacity
              key={e.variationId}
              style={[s.row, !e.available && s.rowDim]}
              activeOpacity={0.7}
              onPress={() => onOpenExercise(e.variationId)}
              onLongPress={() => e.isCustom && handleDelete(e)}
            >
              <View style={{ flex: 1 }}>
                <Text style={[s.rowName, !e.available && s.rowNameDim]} numberOfLines={2}>{e.name}</Text>
                <Text style={s.rowMeta}>
                  {e.muscle}
                  {e.equipment ? ` · ${e.equipment}` : ''}
                  {e.isCompound ? ' · compound' : ''}
                  {!e.available ? " · you don't have the gear" : ''}
                </Text>
              </View>
              {e.isCustom && <View style={s.mineTag}><Text style={s.mineTagText}>MINE</Text></View>}
              <Ionicons name="chevron-forward" size={16} color={C.DIM} />
            </TouchableOpacity>
          ))}
          <View style={{ height: 40 }} />
        </ScrollView>
      )}

      {/* ── Add a custom exercise ── */}
      <Modal visible={addOpen} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setAddOpen(false)}>
        <KeyboardAvoidingView style={s.modalBg} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={s.sheet}>
            <Text style={s.sheetTitle}>Add your own exercise</Text>
            <Text style={s.sheetSub}>
              For a machine or exercise the app doesn't already have.
            </Text>

            <Text style={s.fieldLabel}>NAME</Text>
            <TextInput
              style={s.input}
              value={newName}
              onChangeText={setNewName}
              placeholder="e.g. Belt Squat Machine"
              placeholderTextColor={C.DIM}
              autoCorrect={false}
            />

            <Text style={s.fieldLabel}>EQUIPMENT</Text>
            <View style={s.pickRow}>
              {EQUIPMENT_CHOICES.map(c => (
                <Chip key={c.id} s={s} label={c.label} active={newEq === c.id} onPress={() => setNewEq(c.id)} />
              ))}
            </View>

            <Text style={s.fieldLabel}>WHAT KIND OF EXERCISE IS IT?</Text>
            <Text style={s.fieldHint}>
              Find the one your exercise is most like. This is how the coach knows which
              muscle it trains, what rep range to use, and how to add weight over time.
            </Text>
            <ScrollView style={s.mvScroll} showsVerticalScrollIndicator={false}>
              {Object.entries(
                movements.reduce<Record<string, typeof movements>>((acc, m) => {
                  (acc[m.muscle] ||= []).push(m);
                  return acc;
                }, {}),
              ).map(([muscleName, group]) => (
                <View key={muscleName}>
                  <Text style={s.mvGroup}>{muscleName}</Text>
                  {group.map(m => (
                    <TouchableOpacity
                      key={m.id}
                      style={[s.mvRow, newMv === m.id && s.mvRowActive]}
                      onPress={() => setNewMv(m.id)}
                      activeOpacity={0.7}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={s.mvLabel}>{m.label}</Text>
                        {/* The examples are what people actually match against —
                            "Squat" alone is abstract, "back squat, leg press" is not. */}
                        {m.examples ? <Text style={s.mvExamples}>{m.examples}</Text> : null}
                      </View>
                      {newMv === m.id && <Ionicons name="checkmark-circle" size={20} color={C.GREEN} />}
                    </TouchableOpacity>
                  ))}
                </View>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={[s.saveBtn, (!newMv || newName.trim().length === 0 || saving) && { opacity: 0.5 }]}
              onPress={handleAdd}
              disabled={!newMv || newName.trim().length === 0 || saving}
              activeOpacity={0.85}
            >
              <Text style={s.saveBtnText}>{saving ? 'Saving…' : 'Add exercise'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.cancelBtn} onPress={() => setAddOpen(false)} activeOpacity={0.7}>
              <Text style={s.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

function Chip({ s, label, active, onPress }: { s: any; label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.chip, active && s.chipActive]} onPress={onPress} activeOpacity={0.7}>
      <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (C: UiPalette) => StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.BG },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8,
  },
  headerBtn:   { flexDirection: 'row', alignItems: 'center' },
  backText:    { color: C.GREEN, fontSize: 16, fontWeight: '600', fontFamily: 'Archivo_600SemiBold' },
  headerTitle: { color: C.TEXT, fontSize: 13, letterSpacing: 1.6, fontFamily: 'Archivo_800ExtraBold' },

  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginHorizontal: 20, paddingHorizontal: 12, height: 42,
    backgroundColor: C.SURF, borderRadius: 8, borderWidth: 1, borderColor: C.BORDER,
  },
  search: { flex: 1, color: C.TEXT, fontSize: 15 },

  // maxHeight was clipping the chips — the row needs to fit a 34px chip plus
  // its vertical padding, or the labels get cut in half.
  chipRow:        { flexGrow: 0, marginTop: 12, paddingVertical: 4 },
  chipRowContent: { paddingHorizontal: 20, gap: 8, alignItems: 'center', paddingVertical: 2 },
  chipDiv:        { width: 1, height: 20, backgroundColor: C.BORDER, marginHorizontal: 4 },
  chip: {
    paddingHorizontal: 13, height: 34, justifyContent: 'center',
    borderRadius: 999, borderWidth: 1, borderColor: C.BORDER,
  },
  chipActive:     { borderColor: C.GREEN, backgroundColor: C.GREEN_BG },
  chipText:       { color: C.DIM2, fontSize: 12, fontWeight: '600', fontFamily: 'Archivo_600SemiBold', textTransform: 'capitalize' },
  chipTextActive: { color: C.GREEN },

  listContent: { paddingHorizontal: 20, paddingTop: 14 },
  count:       { color: C.DIM, fontSize: 11, letterSpacing: 1.1, marginBottom: 10, fontFamily: 'Archivo_800ExtraBold' },

  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.BORDER,
  },
  rowDim:     { opacity: 0.45 },
  rowName:    { color: C.TEXT, fontSize: 15, fontFamily: 'Archivo_600SemiBold' },
  rowNameDim: { color: C.DIM2 },
  rowMeta:    { color: C.DIM, fontSize: 11, marginTop: 3, textTransform: 'capitalize' },

  mineTag:     { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: C.GREEN_BG },
  mineTagText: { color: C.GREEN, fontSize: 9, letterSpacing: 0.8, fontFamily: 'Archivo_800ExtraBold' },

  emptyBody: { color: C.DIM2, fontSize: 14, lineHeight: 21, marginTop: 20 },

  modalBg: { flex: 1, backgroundColor: C.SCRIM, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: C.MODAL, borderTopLeftRadius: 22, borderTopRightRadius: 22,
    padding: 22, maxHeight: '88%',
  },
  sheetTitle: { color: C.TEXT, fontSize: 20, fontFamily: 'Archivo_800ExtraBold', letterSpacing: -0.4 },
  sheetSub:   { color: C.DIM2, fontSize: 13, lineHeight: 19, marginTop: 6 },

  fieldLabel: { color: C.DIM, fontSize: 10, letterSpacing: 1.2, marginTop: 18, marginBottom: 7, fontFamily: 'Archivo_800ExtraBold' },
  input: {
    color: C.TEXT, fontSize: 16, paddingVertical: 11, paddingHorizontal: 14,
    borderWidth: 1, borderColor: C.BORDER, borderRadius: 8, backgroundColor: C.INPUT,
  },
  pickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

  fieldHint:   { color: C.DIM2, fontSize: 12, lineHeight: 17, marginBottom: 10, marginTop: -3 },
  mvScroll:    { maxHeight: 260, marginTop: 2 },
  mvGroup: {
    color: C.DIM, fontSize: 10, letterSpacing: 1.2, fontFamily: 'Archivo_800ExtraBold',
    textTransform: 'uppercase', marginTop: 12, marginBottom: 6,
  },
  mvRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8,
    borderWidth: 1, borderColor: C.BORDER, marginBottom: 6,
  },
  mvRowActive: { borderColor: C.GREEN },
  mvLabel:     { color: C.TEXT, fontSize: 14, fontFamily: 'Archivo_600SemiBold' },
  mvExamples:  { color: C.DIM, fontSize: 11, lineHeight: 15, marginTop: 2 },

  saveBtn: {
    backgroundColor: C.GREEN, borderRadius: 8, height: 52,
    alignItems: 'center', justifyContent: 'center', marginTop: 18,
  },
  saveBtnText:   { color: C.ON_ACCENT, fontSize: 16, fontFamily: 'Archivo_800ExtraBold' },
  cancelBtn:     { alignItems: 'center', paddingVertical: 14 },
  cancelBtnText: { color: C.DIM, fontSize: 14, fontFamily: 'Archivo_600SemiBold' },
});
