import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReduceMotion } from '~/lib/motion';
import { fonts, useTheme } from '~/lib/theme';

type Tone = 'ok' | 'bad';
type Item = { id: number; message: string; tone: Tone };

const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => {});

/** Returns `toast(message, tone?)`. */
export const useToast = () => useContext(ToastContext);

/** One toast stack for the whole app. A native Modal (an open sheet) draws above it, so toast after the sheet closes. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<Item[]>([]);
  const next = useRef(0);
  const toast = useCallback((message: string, tone: Tone = 'ok') => {
    const id = ++next.current;
    setItems((t) => [...t.slice(-2), { id, message, tone }]);
    AccessibilityInfo.announceForAccessibility(message);
    setTimeout(() => setItems((t) => t.filter((x) => x.id !== id)), tone === 'bad' ? 6000 : 3500);
  }, []);
  return (
    <ToastContext.Provider value={toast}>
      {children}
      <View pointerEvents="none" style={[s.stack, { bottom: insets.bottom + 80 }]}>
        {items.map((item) => <ToastCard key={item.id} item={item} />)}
      </View>
    </ToastContext.Provider>
  );
}

function ToastCard({ item }: { item: Item }) {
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
    </Animated.View>
  );
}

const s = StyleSheet.create({
  stack: { position: 'absolute', left: 16, right: 16, gap: 8 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
