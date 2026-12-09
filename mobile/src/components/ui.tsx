import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Money } from '@/lib/domain/money';
import { PressScale } from '~/components/PressScale';
import { Skeleton, SkeletonRow } from '~/components/Skeleton';
import { useHide } from '~/lib/hide';
import { useReduceMotion } from '~/lib/motion';
import { peso } from '~/lib/money';
import { fonts, useTheme } from '~/lib/theme';

/** The web app's "rise" on load: a screen's content fades in while sliding up a few pixels. Reduced motion shows it at once. */
function Rise({ children }: { children: ReactNode }) {
  const reduce = useReduceMotion();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: reduce ? 0 : 320, useNativeDriver: true }).start();
  }, [v, reduce]);
  return <Animated.View style={{ gap: 12, opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>{children}</Animated.View>;
}

export function Screen(props: {
  title: string;
  subtitle?: string;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** An extra header button, left of hide-amounts. */
  action?: ReactNode;
  /** Stops scrolling and pull-to-refresh, e.g. while a row is being dragged. */
  locked?: boolean;
  /** True when the screen shows its own eye beside the hero amount, so the header has none. */
  heroEye?: boolean;
  /** Pinned under the scrolling content, above the tab bar. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const c = useTheme();
  const { hide, toggle } = useHide();
  const insets = useSafeAreaInsets();
  const body = (
    <ScrollView
      style={{ backgroundColor: c.bg }}
      keyboardShouldPersistTaps="handled"
      scrollEnabled={!props.locked}
      // On a wide screen (a tablet, or a Z Fold opened up) the content stays a readable column in the middle.
      contentContainerStyle={{ width: '100%', maxWidth: 760, alignSelf: 'center', padding: 16, paddingTop: insets.top + 12, paddingBottom: 32, gap: 12 }}
      refreshControl={
        props.onRefresh ? <RefreshControl refreshing={!!props.refreshing} onRefresh={props.onRefresh} tintColor={c.accent} enabled={!props.locked} /> : undefined
      }
    >
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={[s.h1, { color: c.ink, fontFamily: fonts.display }]}>{props.title}</Text>
          {props.subtitle ? <Text style={[s.sub, { color: c.muted, fontFamily: fonts.body }]}>{props.subtitle}</Text> : null}
        </View>
        {props.action}
        {props.heroEye ? null : (
          <Pressable
            onPress={toggle}
            accessibilityRole="switch"
            accessibilityState={{ checked: hide }}
            accessibilityLabel="Hide amounts"
            hitSlop={8}
            style={[s.eye, { backgroundColor: hide ? c.accent : c.soft }]}
          >
            <Ionicons name={hide ? 'eye-off-outline' : 'eye-outline'} size={18} color={hide ? c.onAccent : c.ink} />
          </Pressable>
        )}
      </View>
      <Rise>{props.children}</Rise>
    </ScrollView>
  );
  if (!props.footer) return body;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {body}
      <View style={{ width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, gap: 8, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.bg }}>{props.footer}</View>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const c = useTheme();
  return <View style={[s.card, { backgroundColor: c.surface, borderColor: c.line }, style]}>{children}</View>;
}

export function Label({ children }: { children: ReactNode }) {
  const c = useTheme();
  return <Text style={[s.label, { color: c.muted, fontFamily: fonts.bodyBold }]}>{children}</Text>;
}

export function Body({ children, style, bold }: { children: ReactNode; style?: TextStyle; bold?: boolean }) {
  const c = useTheme();
  return <Text style={[{ color: c.ink, fontSize: 15, fontFamily: bold ? fonts.bodyBold : fonts.body }, style]}>{children}</Text>;
}

/** A peso figure that respects hide-amounts. */
export function Amount({ value, style, symbol, signed, fit }: { value: Money; style?: TextStyle; symbol?: boolean; signed?: boolean; /** Shrink the figure to stay on one line when the space is narrow. */ fit?: boolean }) {
  const c = useTheme();
  const { hide } = useHide();
  return (
    <Text
      style={[{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15, fontVariant: ['tabular-nums'] }, style]}
      {...(fit ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.6 } : {})}
    >
      {signed && !hide && value > 0 ? '+' : ''}
      {peso(value, hide, { symbol })}
    </Text>
  );
}

export function Bar({ fraction, color, over }: { fraction: number; color: string; over?: boolean }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const w = Math.max(0, Math.min(1, fraction)) * 100;
  // Like the web's bar grow: the fill runs out from the left when it first shows, and eases to a new value.
  const [grow] = useState(() => new Animated.Value(reduce ? w : 0));
  useEffect(() => {
    Animated.timing(grow, { toValue: w, duration: reduce ? 0 : 600, useNativeDriver: false }).start();
  }, [grow, w, reduce]);
  return (
    <View style={[s.track, { backgroundColor: c.soft }]}>
      <Animated.View style={{ width: grow.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }), height: 6, borderRadius: 3, backgroundColor: over ? c.err : color }} />
    </View>
  );
}

/**
 * Skeleton shapes while a screen's data loads. `plan` is a figure band over grouped rows; `inbox` is cards with their buttons;
 * `form` is a few fields.
 */
export function Loading({ shape = 'plan' }: { shape?: 'plan' | 'inbox' | 'form' | 'history' | 'forecast' | 'loans' | 'now' }) {
  return (
    <View style={{ gap: 12 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
      {shape === 'history' ? (
        <>
          <Skeleton height={52} radius={14} />
          <Skeleton height={46} radius={999} />
          <Skeleton height={120} radius={14} />
          <Card style={{ gap: 12 }}>
            <Skeleton height={18} width="40%" />
            <View style={{ alignItems: 'center' }}>
              <Skeleton height={150} width={150} radius={999} />
            </View>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} height={18} />
            ))}
          </Card>
        </>
      ) : shape === 'forecast' ? (
        <>
          <Skeleton height={44} radius={999} />
          <Skeleton height={150} radius={14} />
          <Card style={{ gap: 12 }}>
            <Skeleton height={18} width="40%" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} height={40} width={90} radius={999} />
              ))}
            </View>
            <Skeleton height={130} />
          </Card>
        </>
      ) : shape === 'loans' ? (
        <>
          <Skeleton height={110} radius={14} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={40} width={90} radius={999} />
            ))}
          </View>
          {[0, 1].map((i) => (
            <Card key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Skeleton height={66} width={66} radius={999} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton height={16} width="60%" />
                <Skeleton height={16} />
                <Skeleton height={16} width="80%" />
              </View>
            </Card>
          ))}
        </>
      ) : shape === 'now' ? (
        <>
          <Skeleton height={130} radius={14} />
          <Card>
            <SkeletonRow />
            <SkeletonRow />
          </Card>
        </>
      ) : shape === 'inbox' ? (
        [0, 1, 2].map((i) => (
          <Card key={i} style={{ gap: 12 }}>
            <SkeletonRow />
            <Skeleton height={40} radius={999} />
          </Card>
        ))
      ) : shape === 'form' ? (
        <>
          <Skeleton height={96} radius={14} />
          <Skeleton height={48} radius={999} />
          <Skeleton height={52} />
          <Skeleton height={86} radius={12} />
        </>
      ) : (
        <>
          <Skeleton height={130} radius={14} />
          {[0, 1].map((i) => (
            <Card key={i}>
              <SkeletonRow />
              <SkeletonRow />
            </Card>
          ))}
        </>
      )}
    </View>
  );
}

/** The one tickbox: a rounded square, accent green with a check mark when ticked. Put it inside a Pressable that carries the tap. */
export function Tick({ on, size = 24 }: { on: boolean; size?: number }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  // Tick pop, like the web: the box shrinks a little and springs past full size when it turns on.
  const [pop] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!on || reduce) return;
    pop.setValue(0.7);
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
  }, [on, reduce, pop]);
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.3), borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : 'transparent', borderColor: on ? c.accent : c.muted, transform: [{ scale: pop }] }}
    >
      {on ? <Text style={{ color: c.onAccent, fontSize: Math.round(size * 0.55), lineHeight: Math.round(size * 0.7), fontFamily: fonts.bodyBold }}>✓</Text> : null}
    </Animated.View>
  );
}

export function Notice({ children, tone }: { children: ReactNode; tone?: 'error' }) {
  const c = useTheme();
  // Every screen says "Loading…" while its data loads; show placeholder bars for that instead of a line of text.
  if (children === 'Loading…') return <Loading />;
  return (
    <Card style={tone === 'error' ? { backgroundColor: c.errTint, borderColor: c.err } : undefined}>
      <Text style={{ color: tone === 'error' ? c.err : c.muted, fontFamily: fonts.body, fontSize: 15 }}>{children}</Text>
    </Card>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  h1: { fontSize: 24, lineHeight: 30 },
  sub: { fontSize: 14, marginTop: 2 },
  eye: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 10, borderWidth: 1, padding: 14, gap: 8 },
  label: { fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
});

/** A round choice button. Selected is filled with the accent. */
export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <PressScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      innerStyle={{ minHeight: 40, borderRadius: 999, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : c.soft }}
    >
      <Text style={{ color: on ? c.onAccent : c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{label}</Text>
    </PressScale>
  );
}

/** One horizontally swipeable row of chips. */
export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {children}
    </ScrollView>
  );
}
