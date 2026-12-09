import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReduceMotion } from '~/lib/motion';
import { fonts, useTheme } from '~/lib/theme';

export interface SlideOption {
  value: string;
  label: string;
  icon?: ReactNode;
}

/** Two to four choices with a sliding highlight. */
export function SlideSwitch({ options, value, onChange, label, compact }: { options: SlideOption[]; value: string; onChange: (value: string) => void; label: string; /** Icons only, with the name shown just for the chosen one (needs an icon on every option). */ compact?: boolean }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [width, setWidth] = useState(0);
  const at = options.findIndex((o) => o.value === value);
  const each = width / (options.length || 1);
  const [x] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(x, { toValue: Math.max(0, at) * each, duration: reduce ? 0 : 300, useNativeDriver: true }).start();
  }, [at, each, reduce, x]);
  return (
    <View style={[s.box, { backgroundColor: c.soft }]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <View style={s.row} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {!compact && at >= 0 && width > 0 ? <Animated.View style={[s.thumb, { width: each, backgroundColor: c.accent, transform: [{ translateX: x }] }]} /> : null}
        {options.map((o, i) => (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="radio" accessibilityState={{ checked: i === at }} accessibilityLabel={o.label} style={[s.option, compact && { flex: i === at ? 2.4 : 1 }, compact && i === at && { backgroundColor: c.accent, borderRadius: 999 }]}>
            {o.icon}
            {compact && i !== at ? null : <Text numberOfLines={1} style={{ color: i === at ? c.onAccent : c.muted, fontFamily: fonts.bodyBold, fontSize: 14 }}>{o.label}</Text>}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  box: { borderRadius: 999, padding: 4 },
  row: { flexDirection: 'row' },
  thumb: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: 999 },
  option: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 4 },
});
