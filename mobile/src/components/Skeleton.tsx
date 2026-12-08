import { useEffect, useState } from 'react';
import { Animated, View, type DimensionValue } from 'react-native';
import { useReduceMotion } from '~/lib/motion';
import { useTheme } from '~/lib/theme';

/** A pulsing block that stands where content is loading. */
export function Skeleton({ width = '100%', height = 16, radius = 10 }: { width?: DimensionValue; height?: DimensionValue; radius?: number }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [pulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduce) return pulse.setValue(1);
    const loop = Animated.loop(
      Animated.sequence([Animated.timing(pulse, { toValue: 0.5, duration: 700, useNativeDriver: true }), Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true })]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduce, pulse]);
  return <Animated.View style={{ width, height, borderRadius: radius, backgroundColor: c.soft, opacity: pulse }} />;
}

/** A loading list row: avatar, two lines and an amount. */
export function SkeletonRow() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
      <Skeleton width={40} height={40} radius={999} />
      <View style={{ flex: 1, gap: 8 }}>
        <Skeleton width="60%" height={14} />
        <Skeleton width="35%" height={10} />
      </View>
      <Skeleton width={72} height={16} />
    </View>
  );
}
