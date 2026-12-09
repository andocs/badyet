import { useEffect, useState } from 'react';
import { Animated, Pressable } from 'react-native';
import { useReduceMotion } from '~/lib/motion';
import { useTheme } from '~/lib/theme';

/** An on/off switch whose thumb slides; same props as React Native's Switch. */
export function AppSwitch({ value, onValueChange, label, disabled }: { value: boolean; onValueChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [x] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    Animated.timing(x, { toValue: value ? 1 : 0, duration: reduce ? 0 : 200, useNativeDriver: false }).start();
  }, [value, reduce, x]);
  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled: !!disabled }}
      accessibilityLabel={label}
      style={{ height: 44, justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}
    >
      <Animated.View style={{ width: 50, height: 30, borderRadius: 999, backgroundColor: x.interpolate({ inputRange: [0, 1], outputRange: [c.soft, c.accent] }) }}>
        <Animated.View style={{ position: 'absolute', top: 3, left: x.interpolate({ inputRange: [0, 1], outputRange: [3, 23] }), width: 24, height: 24, borderRadius: 12, backgroundColor: x.interpolate({ inputRange: [0, 1], outputRange: [c.muted, c.onAccent] }) }} />
      </Animated.View>
    </Pressable>
  );
}
