import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReduceMotion } from '~/lib/motion';
import { fonts, useTheme } from '~/lib/theme';

type Tone = 'ok' | 'bad';
type Action = { label: string; onPress: () => void };
type Item = { id: number; message: string; tone: Tone; action?: Action };

const ToastContext = createContext<(message: string, tone?: Tone, action?: Action) => void>(() => {});

/** Returns `toast(message, tone?, action?)`. An action shows as a text button on the toast (for example Undo). */
export const useToast = () => useContext(ToastContext);

/** One toast stack for the whole app. A native Modal (an open sheet) draws above it, so toast after the sheet closes. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<Item[]>([]);
  const next = useRef(0);
  const dismiss = useCallback((id: number) => setItems((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((message: string, tone: Tone = 'ok', action?: Action) => {
    const id = ++next.current;
    setItems((t) => [...t.slice(-2), { id, message, tone, action }]);
    AccessibilityInfo.announceForAccessibility(message);
    setTimeout(() => dismiss(id), tone === 'bad' || action ? 6000 : 3500);
  }, [dismiss]);
  return (
    <ToastContext.Provider value={toast}>
      {children}
      <View pointerEvents="box-none" style={[s.stack, { bottom: insets.bottom + 80 }]}>
        {items.map((item) => <ToastCard key={item.id} item={item} onDismiss={() => dismiss(item.id)} />)}
      </View>
    </ToastContext.Provider>
  );
}

function ToastCard({ item, onDismiss }: { item: Item; onDismiss: () => void }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(shown, { toValue: 1, duration: reduce ? 0 : 250, useNativeDriver: true }).start();
  }, [reduce, shown]);
  return (
    <Animated.View style={[s.toast, { backgroundColor: c.surface, borderColor: c.line, opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
      <View style={[s.dot, { backgroundColor: item.tone === 'bad' ? c.err : c.accent }]} />
      <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{item.message}</Text>
      {item.action ? (
        <Pressable
          onPress={() => {
            item.action?.onPress();
            onDismiss();
          }}
          accessibilityRole="button"
          hitSlop={8}
          style={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 }}
        >
          <Text style={{ color: item.tone === 'bad' ? c.err : c.accentText, fontFamily: fonts.bodyBold, fontSize: 14 }}>{item.action.label}</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  stack: { position: 'absolute', left: 16, right: 16, gap: 8 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
