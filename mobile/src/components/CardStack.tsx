import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReduceMotion } from '~/lib/motion';
import { fonts, useTheme } from '~/lib/theme';

export interface StackAccount {
  id: string;
  name: string;
  kind: string;
  color: string;
  balanceText: string;
}

const CARD = 64;
const FAN_STEP = 48;

/**
 * Choosing an account: the chosen card sits over two peeking ones; pressing fans them all out. With `noneLabel` there is also a
 * "no account" card, whose value is "".
 */
export function CardStack({ accounts, value, onChange, label, noneLabel }: { accounts: StackAccount[]; value: string | null; onChange: (value: string) => void; label: string; noneLabel?: string }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [fan, setFan] = useState(false);
  const list: StackAccount[] = noneLabel ? [{ id: '', name: noneLabel, kind: '', color: '#4A5568', balanceText: '' }, ...accounts] : accounts;
  const on = Math.max(0, list.findIndex((a) => a.id === (value ?? '')));
  // The chosen card is always on top, fanned out or stacked; the rest follow in their usual order.
  const order = [on, ...list.map((_, i) => i).filter((i) => i !== on)];
  const height = fan ? (list.length - 1) * FAN_STEP + CARD : CARD + Math.min(list.length - 1, 2) * 11;
  const [tall] = useState(() => new Animated.Value(height));
  useEffect(() => {
    Animated.timing(tall, { toValue: height, duration: reduce ? 0 : 400, useNativeDriver: false }).start();
  }, [height, reduce, tall]);

  const press = (id: string) => {
    if (!fan) return setFan(true);
    setFan(false);
    if (id !== value) onChange(id);
  };

  return (
    <View style={s.host}>
      <Text style={[s.label, { color: c.muted, fontFamily: fonts.bodyBold }]}>{label}</Text>
      <Animated.View style={{ height: tall }}>
        {list.map((a, i) => {
          const pos = order.indexOf(i);
          return (
            <StackCard
              key={a.id}
              account={a}
              y={fan ? pos * FAN_STEP : Math.min(pos, 2) * 10}
              scale={fan ? 1 : 1 - Math.min(pos, 2) * 0.035}
              z={fan ? pos + 1 : list.length - pos}
              reachable={fan || pos === 0}
              selected={i === on}
              expanded={fan}
              reduce={reduce}
              onPress={() => press(a.id)}
            />
          );
        })}
      </Animated.View>
      <Text style={[s.hint, { color: c.muted, fontFamily: fonts.body }]}>{fan ? 'Tap one to take it out' : 'Tap to see all your accounts'}</Text>
    </View>
  );
}

function StackCard({ account, y, scale, z, reachable, selected, expanded, reduce, onPress }: { account: StackAccount; y: number; scale: number; z: number; reachable: boolean; selected: boolean; expanded: boolean; reduce: boolean; onPress: () => void }) {
  const [top] = useState(() => new Animated.Value(y));
  const [size] = useState(() => new Animated.Value(scale));
  const [lift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const duration = reduce ? 0 : 320;
    Animated.parallel([Animated.timing(top, { toValue: y, duration, useNativeDriver: true }), Animated.timing(size, { toValue: scale, duration, useNativeDriver: true })]).start();
  }, [y, scale, reduce, top, size]);
  const pull = (to: number) => Animated.timing(lift, { toValue: to, duration: reduce ? 0 : 180, useNativeDriver: true }).start();
  const transform = [
    { translateX: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) },
    { translateY: Animated.add(top, Animated.multiply(lift, -12)) },
    { rotate: lift.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-3.5deg'] }) },
    { scale: size },
  ];
  return (
    <Animated.View style={[s.slot, { zIndex: z, transform }]}>
      <Pressable
        onPress={onPress}
        onPressIn={() => pull(1)}
        onPressOut={() => pull(0)}
        accessible={reachable}
        importantForAccessibility={reachable ? 'yes' : 'no-hide-descendants'}
        accessibilityElementsHidden={!reachable}
        accessibilityRole="button"
        accessibilityLabel={[account.name, account.kind, account.balanceText].filter(Boolean).join(', ')}
        accessibilityState={expanded ? { selected } : { expanded: false }}
        style={[s.card, { backgroundColor: account.color }]}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={[s.white, { fontFamily: fonts.display, fontSize: 15 }]}>{account.name}</Text>
          <Text numberOfLines={1} style={[s.white, { fontFamily: fonts.bodyBold, fontSize: 12, opacity: 0.85 }]}>{account.kind}</Text>
        </View>
        <Text style={[s.white, { fontFamily: fonts.display, fontSize: 15, fontVariant: ['tabular-nums'] }]}>{account.balanceText}</Text>
      </Pressable>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  host: { marginVertical: 10 },
  label: { fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase', marginBottom: 14 },
  hint: { fontSize: 12, marginTop: 14 },
  slot: { position: 'absolute', left: 0, right: 0, top: 0 },
  card: { height: CARD, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', gap: 12 },
  white: { color: '#fff' },
});
