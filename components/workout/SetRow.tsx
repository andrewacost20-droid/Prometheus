import React, { useRef } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Platform,
} from 'react-native';
import type { UiPalette } from '../../theme';
import { usePalette, useThemedStyles } from '../../useTheme';

export interface SetRowProps {
  setNumber: number;
  plannedWeight: number;
  plannedReps: number;
  actualWeight: string;
  actualReps: string;
  isDone: boolean;
  isActive: boolean;      // first undone set — Did It enabled
  isWarmup?: boolean;     // ramp set — shows "W", dimmer styling
  unitLabel?: string;     // "lbs" | "lbs each" | "kg" (paired dumbbells)
  step?: number;          // weight stepper increment (5 lb / 2.5 kg)
  onWeightChange: (v: string) => void;
  onRepsChange: (v: string) => void;
  onDidIt: () => void;
  onUndo?: () => void;    // tap the ✓ to unlock a completed set for editing
  onRemove?: () => void;  // undefined = don't show remove button
}

export function SetRow({
  setNumber, plannedWeight, plannedReps,
  actualWeight, actualReps,
  isDone, isActive, isWarmup, unitLabel, step = 5,
  onWeightChange, onRepsChange, onDidIt, onUndo, onRemove,
}: SetRowProps) {
  const C = usePalette();
  const s = useThemedStyles(makeStyles);
  const repsRef = useRef<TextInput>(null);

  const isUpcoming = !isDone && !isActive;

  // Steppers (active row only): weight ±5, reps ±1 — faster than the
  // keyboard mid-set. Empty input steps from the ghost value.
  function stepWeight(delta: number) {
    const cur = parseFloat(actualWeight) || plannedWeight;
    onWeightChange(String(Math.max(0, Math.round((cur + delta) * 2) / 2)));
  }
  function stepReps(delta: number) {
    const cur = parseInt(actualReps, 10) || plannedReps;
    onRepsChange(String(Math.max(0, cur + delta)));
  }

  const rowStyle = [
    s.row,
    isDone    && s.rowDone,
    isActive  && s.rowActive,
    isUpcoming && s.rowUpcoming,
    isWarmup  && s.rowWarmup,
  ];

  return (
    <View style={rowStyle}>
      {/* Set number ("W" for warm-up ramp sets) */}
      <Text style={[s.setNum, isDone && s.setNumDone, isWarmup && s.setNumWarmup]}>
        {isWarmup ? 'W' : setNumber}
      </Text>

      {/* Weight input (with ±5 steppers on the active row) */}
      {isActive && (
        <TouchableOpacity style={s.stepBtn} onPress={() => stepWeight(-step)} hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}>
          <Text style={s.stepText}>−</Text>
        </TouchableOpacity>
      )}
      <View style={s.inputWrap}>
        <TextInput
          style={[s.input, isDone && s.inputDone]}
          value={actualWeight}
          onChangeText={onWeightChange}
          placeholder={String(plannedWeight)}
          placeholderTextColor={C.GHOST}
          keyboardType="decimal-pad"
          returnKeyType="next"
          onSubmitEditing={() => repsRef.current?.focus()}
          editable={!isDone}
          selectTextOnFocus
        />
        <Text style={s.unit}>
          {isActive
            ? (unitLabel === 'lbs each' ? 'ea' : '')  // compact — steppers squeeze the row
            : (unitLabel ?? 'lbs')}
        </Text>
      </View>
      {isActive && (
        <TouchableOpacity style={s.stepBtn} onPress={() => stepWeight(step)} hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}>
          <Text style={s.stepText}>+</Text>
        </TouchableOpacity>
      )}

      {/* × separator */}
      {!isActive && <Text style={s.separator}>×</Text>}

      {/* Reps input (with ±1 steppers on the active row) */}
      {isActive && (
        <TouchableOpacity style={s.stepBtn} onPress={() => stepReps(-1)} hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}>
          <Text style={s.stepText}>−</Text>
        </TouchableOpacity>
      )}
      <TextInput
        ref={repsRef}
        style={[s.input, s.repsInput, isDone && s.inputDone, isActive && s.repsInputActive]}
        value={actualReps}
        onChangeText={onRepsChange}
        placeholder={String(plannedReps)}
        placeholderTextColor={C.GHOST}
        keyboardType="number-pad"
        returnKeyType="done"
        editable={!isDone}
        selectTextOnFocus
      />
      {isActive && (
        <TouchableOpacity style={s.stepBtn} onPress={() => stepReps(1)} hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}>
          <Text style={s.stepText}>+</Text>
        </TouchableOpacity>
      )}

      {/* Action button / remove */}
      {isDone ? (
        <TouchableOpacity
          style={s.doneChip}
          onPress={onUndo}
          disabled={!onUndo}
          activeOpacity={0.6}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={s.doneCheck}>✓</Text>
          {onUndo && <Text style={s.doneEditHint}>edit</Text>}
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          style={[s.didItBtn, !isActive && s.didItBtnDim]}
          onPress={isActive ? onDidIt : undefined}
          activeOpacity={isActive ? 0.7 : 1}
        >
          <Text style={[s.didItText, !isActive && s.didItTextDim]}>DID IT</Text>
        </TouchableOpacity>
      )}

      {/* Remove button for upcoming sets */}
      {onRemove && !isDone && (
        <TouchableOpacity style={s.removeBtn} onPress={onRemove} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={s.removeText}>−</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ---- colours ----

const makeStyles = (C: UiPalette) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 6,
    backgroundColor: C.SURFACE,
    borderWidth: 1,
    borderColor: C.BORDER,
    gap: 8,
  },
  rowActive: {
    backgroundColor: C.ACTIVE,
    borderColor: C.GREEN_BD,
  },
  rowDone: {
    opacity: 0.65,
  },
  rowUpcoming: {
    opacity: 0.45,
  },

  setNum: {
    width: 22,
    color: C.DIM,
    fontSize: 13,
    fontWeight: '700', fontFamily: 'Archivo_800ExtraBold',
    textAlign: 'center',
  },
  setNumDone: {
    color: C.GREEN,
  },
  rowWarmup: {
    borderStyle: 'dashed',
  },
  setNumWarmup: {
    color: C.DIM2,
  },

  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.INPUT,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: C.BORDER,
    paddingHorizontal: 10,
    height: 40,
  },
  input: {
    flex: 1,
    color: C.TEXT,
    fontSize: 16,
    fontWeight: '600', fontFamily: 'Archivo_600SemiBold',
    padding: 0,
    ...Platform.select({ android: { paddingVertical: 0 } }),
  },
  repsInput: {
    width: 52,
    flex: undefined,
    textAlign: 'center',
    backgroundColor: C.INPUT,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: C.BORDER,
    height: 40,
    paddingHorizontal: 8,
  },
  repsInputActive: {
    width: 44,
    paddingHorizontal: 4,
  },
  stepBtn: {
    width: 26,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    backgroundColor: C.STEPPER,
    borderWidth: 1,
    borderColor: C.BORDER,
  },
  stepText: {
    color: C.DIM2,
    fontSize: 17,
    fontWeight: '600', fontFamily: 'Archivo_600SemiBold',
    lineHeight: 20,
  },
  inputDone: {
    color: C.TEXT,
  },
  unit: {
    color: C.DIM,
    fontSize: 12,
    marginLeft: 4,
  },

  separator: {
    color: C.DIM,
    fontSize: 14,
    fontWeight: '700', fontFamily: 'Archivo_800ExtraBold',
  },

  didItBtn: {
    backgroundColor: C.GREEN,
    borderRadius: 7,
    paddingVertical: 9,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 70,
  },
  didItBtnDim: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: C.BORDER,
  },
  didItText: {
    color: C.ON_ACCENT,
    fontSize: 11,
    fontWeight: '800', fontFamily: 'Archivo_800ExtraBold',
    letterSpacing: 0.5,
  },
  didItTextDim: {
    color: C.DIM,
  },

  doneChip: {
    width: 70,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.GREEN + '1a',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: C.GREEN + '44',
  },
  doneCheck: {
    color: C.GREEN,
    fontSize: 16,
    fontWeight: '800', fontFamily: 'Archivo_800ExtraBold',
  },
  doneEditHint: {
    color: C.GREEN + '99',
    fontSize: 8,
    fontWeight: '700', fontFamily: 'Archivo_800ExtraBold',
    letterSpacing: 0.5,
    marginTop: 1,
  },

  removeBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#333',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeText: {
    color: C.DIM2,
    fontSize: 14,
    lineHeight: 16,
    fontWeight: '700', fontFamily: 'Archivo_800ExtraBold',
  },
});
