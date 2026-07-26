import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';

interface Props {
  secondsLeft: number;
  totalSeconds: number;
  onSkip: () => void;
  onAddThirty: () => void;
}

export function RestTimerBar({ secondsLeft, totalSeconds, onSkip, onAddThirty }: Props) {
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
const C = {
  BG:     '#0f1d14',
  BORDER: '#1d3a28',
  BLUE:   '#22c55e',
  RED:    '#ef4444',
  TEXT:   '#ffffff',
  DIM:    '#6b7280',
} as const;

const s = StyleSheet.create({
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
    backgroundColor: C.BLUE,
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
    fontWeight: '700',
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
    width: 110,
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
    color: C.BLUE,
    fontSize: 12,
    fontWeight: '700',
  },
  skipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#1d3a28',
  },
  skipBtnText: {
    color: C.TEXT,
    fontSize: 12,
    fontWeight: '600',
  },
});
