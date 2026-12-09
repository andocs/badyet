import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useReduceMotion } from '~/lib/motion';
import { fonts, useTheme } from '~/lib/theme';
import { PressScale } from './PressScale';

const ROW = 48;
const MAX_ROWS = 7;

/** A header over a pill; tapping the pill opens a list that floats above it (below when there is no room above). */
export function Dropdown<T extends string | null>({ label, value, options, onChange, placeholder, showLabel = true }: { label: string; /** False when the form field around it already shows the label. */ showLabel?: boolean; value: T | null; options: { value: T; label: string }[]; onChange: (value: T) => void; placeholder?: string }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(true);
  const [pillH, setPillH] = useState(48);
  const pill = useRef<ComponentRef<typeof View>>(null);
  const [turn] = useState(() => new Animated.Value(0));
  const [rows, setRows] = useState<Animated.Value[]>([]);
  const chosen = options.find((o) => o.value === value);
  const listH = Math.min(options.length, MAX_ROWS) * ROW;

  useEffect(() => {
    Animated.timing(turn, { toValue: open ? 1 : 0, duration: reduce ? 0 : 200, useNativeDriver: true }).start();
  }, [open, reduce, turn]);

  // The rows fade in one after another, started when the list opens.
  const show = () => {
    const vals = options.map(() => new Animated.Value(reduce ? 1 : 0));
    setRows(vals);
    setOpen(true);
    if (!reduce) Animated.stagger(25, vals.map((v) => Animated.timing(v, { toValue: 1, duration: 140, useNativeDriver: true }))).start();
  };
  const toggle = () => {
    if (open) return setOpen(false);
    if (!pill.current) return show();
    pill.current.measureInWindow((_x: number, y: number) => {
      setUp(y >= listH + 6 + 8);
      show();
    });
  };

  const place = up ? { bottom: pillH + 6 } : { top: pillH + 6 };
  return (
    <View style={{ gap: 6, zIndex: open ? 50 : 0, elevation: open ? 8 : 0 }}>
      {showLabel ? <Text style={[s.flab, { color: open ? c.accentText : c.muted, fontFamily: fonts.bodyBold }]}>{label}</Text> : null}
      <View ref={pill} collapsable={false} onLayout={(e) => setPillH(e.nativeEvent.layout.height)}>
        <PressScale onPress={toggle} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} innerStyle={[s.pill, { backgroundColor: c.soft, borderColor: open ? c.accent : c.line }]}>
          <Text numberOfLines={1} style={{ flex: 1, color: chosen ? c.ink : c.muted, fontFamily: chosen ? fonts.displayBold : fonts.body, fontSize: 16 }}>{chosen ? chosen.label : (placeholder ?? '')}</Text>
          <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}>
            <Ionicons name="chevron-down" size={18} color={c.muted} />
          </Animated.View>
        </PressScale>
        {open ? (
          <View style={[s.list, place, { height: listH, backgroundColor: c.surface, borderColor: c.line }]}>
            <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false}>
              {options.map((o, i) => {
                const on = o.value === value;
                const v = rows[i];
                return (
                  <Animated.View key={String(o.value)} style={v ? { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] } : undefined}>
                    <Pressable
                      onPress={() => {
                        setOpen(false);
                        onChange(o.value);
                      }}
                      accessibilityRole="menuitem"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={o.label}
                      style={[s.row, on && { backgroundColor: c.tint }]}
                    >
                      <Text numberOfLines={1} style={{ flex: 1, color: c.ink, fontFamily: on ? fonts.bodyBold : fonts.body, fontSize: 15 }}>{o.label}</Text>
                      {on ? <Ionicons name="checkmark" size={18} color={c.accentText} /> : null}
                    </Pressable>
                  </Animated.View>
                );
              })}
            </ScrollView>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  flab: { fontSize: 11, lineHeight: 14, letterSpacing: 0.7, textTransform: 'uppercase' },
  pill: { minHeight: 48, borderRadius: 999, borderWidth: 1, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 8 },
  list: { position: 'absolute', left: 0, right: 0, borderRadius: 14, borderWidth: 1, overflow: 'hidden', zIndex: 60, elevation: 10 },
  row: { height: ROW, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
