import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import type { UiPalette } from '../../theme';
import { usePalette, useThemedStyles } from '../../useTheme';

interface Props {
  secondsLeft: number;
  totalSeconds: number;
  onSkip: () => void;
  onAddThirty: () => void;
  onSubFifteen?: () => void;
}

export function RestTimerBar({ secondsLeft, totalSeconds, onSkip, onAddThirty, onSubFifteen }: Props) {
  const s = useThemedStyles(makeStyles);
  const progress = secondsLeft / totalSeconds;
  const isAlmostDone = secondsLeft <= 10;

  const mm = Math.floor(secondsLeft / 60).toString().padStart(2, '0');
  const ss = (secondsLeft % 60).toString().padStart(2, '0');

  return (
    <View style={s.container}>
      {/* Progress track */}
      <View style={s.track}>
        <View style={[s.fill, { width: `${progress * 100}%` as any }, isAlmostDone && s.fillUrgent]} />
      </View>

      <View style={s.row}>
        <View style={s.labelCol}>
          <Text style={s.label}>REST</Text>
          <Text style={s.labelSub}>coach's pick</Text>
        </View>

        <Text style={[s.countdown, isAlmostDone && s.countdownUrgent]}>
          {mm}:{ss}
        </Text>

        <View style={s.buttons}>
          {onSubFifteen && (
            <TouchableOpacity style={s.addBtn} onPress={onSubFifteen}>
              <Text style={s.addBtnText}>−15s</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={s.addBtn} onPress={onAddThirty}>
            <Text style={s.addBtnText}>+30s</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.skipBtn} onPress={onSkip}>
            <Text style={s.skipBtnText}>Skip</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

// Rest bar wears the brand accent — it was the only blue surface in a green
// app (single-accent rule). Red stays for the urgent final seconds (semantic).

const makeStyles = (C: UiPalette) => StyleSheet.create({
  container: {
    backgroundColor: C.BG,
    borderTopWidth: 1,
    borderTopColor: C.BORDER,
    paddingBottom: 8,
  },
  track: {
    height: 3,
    backgroundColor: '#1e3050',
  },
  fill: {
    height: 3,
    backgroundColor: C.GREEN,
    borderRadius: 2,
  },
  fillUrgent: {
    backgroundColor: C.RED,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 4,
  },
  labelCol: {
    width: 68,
  },
  label: {
    color: C.DIM,
    fontSize: 11,
    fontWeight: '700', fontFamily: 'Archivo_800ExtraBold',
    letterSpacing: 1.5,
  },
  labelSub: {
    color: '#4a5568',
    fontSize: 9,
    marginTop: 2,
  },
  countdown: {
    flex: 1,
    textAlign: 'center',
    color: C.TEXT,
    fontSize: 32,
    fontWeight: '200',
    letterSpacing: 2,
    fontVariant: ['tabular-nums'],
  },
  countdownUrgent: {
    color: C.RED,
    fontWeight: '300',
  },
  buttons: {
    flexDirection: 'row',
    gap: 8,
    width: 168,
    justifyContent: 'flex-end',
  },
  addBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: C.BORDER,
  },
  addBtnText: {
    color: C.GREEN,
    fontSize: 12,
    fontWeight: '700', fontFamily: 'Archivo_800ExtraBold',
  },
  skipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: C.GREEN_BD,
  },
  skipBtnText: {
    color: C.TEXT,
    fontSize: 12,
    fontWeight: '600', fontFamily: 'Archivo_600SemiBold',
  },
});
