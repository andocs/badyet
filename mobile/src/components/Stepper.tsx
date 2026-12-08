import { useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReduceMotion } from '~/lib/motion';
import { fonts, useTheme } from '~/lib/theme';

/** A count or percentage with minus and plus; the number rolls the way it moved. */
export function Stepper({ value, onChange, min = 0, max = Number.MAX_SAFE_INTEGER, label, suffix = '' }: { value: number; onChange: (value: number) => void; min?: number; max?: number; label: string; suffix?: string }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [y] = useState(() => new Animated.Value(0));
  const step = (by: number) => {
    onChange(Math.min(max, Math.max(min, value + by)));
    if (reduce) return;
    y.setValue(by * 20);
    Animated.timing(y, { toValue: 0, duration: 220, useNativeDriver: true }).start();
  };
  const button = (by: number, sign: string, name: string, off: boolean) => (
    <Pressable onPress={() => step(by)} disabled={off} accessibilityRole="button" accessibilityLabel={`${name}: ${label}`} accessibilityState={{ disabled: off }} style={[s.btn, { backgroundColor: c.surface, opacity: off ? 0.4 : 1 }]}>
      <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 20 }}>{sign}</Text>
    </Pressable>
  );
  return (
    <View style={s.row}>
      <Text style={[s.label, { color: c.muted, fontFamily: fonts.bodyBold }]}>{label}</Text>
      <View style={[s.box, { backgroundColor: c.soft }]}>
        {button(-1, '−', 'Less', value <= min)}
        <View style={s.window} accessibilityLiveRegion="polite">
          <Animated.Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18, fontVariant: ['tabular-nums'], transform: [{ translateY: y }] }}>{value}{suffix}</Animated.Text>
        </View>
        {button(1, '+', 'More', value >= max)}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { flex: 1, fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase' },
  box: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, padding: 4 },
  btn: { width: 44, height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  window: { minWidth: 56, overflow: 'hidden', alignItems: 'center' },
});
