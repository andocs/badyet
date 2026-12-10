import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useReduceMotion } from '~/lib/motion';
import { fonts, useTheme } from '~/lib/theme';
import { PressScale } from './PressScale';

const ROW = 48;
const MAX_ROWS = 7;
const GAP = 6;
const EDGE = 8;

/**
 * A header over a pill; tapping the pill opens a list under it (above it when there is no room below). The list is drawn in its own
 * window layer, so a sheet or a scrolling card around the dropdown never cuts it off.
 */
export function Dropdown<T extends string | null>({ label, value, options, onChange, placeholder, showLabel = true }: { label: string; /** False when the form field around it already shows the label. */ showLabel?: boolean; value: T | null; options: { value: T; label: string }[]; onChange: (value: T) => void; placeholder?: string }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const win = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState({ x: 0, y: 0, w: 0, h: 48 });
  const pill = useRef<ComponentRef<typeof View>>(null);
  const [turn] = useState(() => new Animated.Value(0));
  const [rows, setRows] = useState<Animated.Value[]>([]);
  const chosen = options.find((o) => o.value === value);
  const wanted = Math.min(options.length, MAX_ROWS) * ROW;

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
    pill.current.measureInWindow((x: number, y: number, w: number, h: number) => {
      setBox({ x, y, w, h });
      show();
    });
  };

  // Below the pill when it fits, otherwise above it; if neither has room the list shrinks to the larger side and scrolls.
  const spaceBelow = win.height - (box.y + box.h) - GAP - EDGE;
  const spaceAbove = box.y - GAP - EDGE;
  const below = spaceBelow >= wanted || spaceBelow >= spaceAbove;
  const listH = Math.max(ROW, Math.min(wanted, below ? spaceBelow : spaceAbove));
  const top = below ? box.y + box.h + GAP : box.y - GAP - listH;

  return (
    <View style={{ gap: 6 }}>
      {showLabel ? <Text style={[s.flab, { color: open ? c.accentText : c.muted, fontFamily: fonts.bodyBold }]}>{label}</Text> : null}
      <View ref={pill} collapsable={false}>
        <PressScale onPress={toggle} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} innerStyle={[s.pill, { backgroundColor: c.soft, borderColor: open ? c.accent : c.line }]}>
          <Text numberOfLines={1} style={{ flex: 1, color: chosen ? c.ink : c.muted, fontFamily: chosen ? fonts.displayBold : fonts.body, fontSize: 16 }}>{chosen ? chosen.label : (placeholder ?? '')}</Text>
          <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}>
            <Ionicons name="chevron-down" size={18} color={c.muted} />
          </Animated.View>
        </PressScale>
      </View>
      {open ? (
        <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setOpen(false)}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close the list" />
          <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
            <View style={[s.list, { top, left: box.x, width: box.w, height: listH, backgroundColor: c.surface, borderColor: c.line }]}>
              <ScrollView showsVerticalScrollIndicator={false}>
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
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  flab: { fontSize: 11, lineHeight: 14, letterSpacing: 0.7, textTransform: 'uppercase' },
  pill: { minHeight: 48, borderRadius: 999, borderWidth: 1, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 8 },
  list: { position: 'absolute', borderRadius: 14, borderWidth: 1, overflow: 'hidden', elevation: 10 },
  row: { height: ROW, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
