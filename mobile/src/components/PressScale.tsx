import { useState, type ReactNode } from 'react';
import { Animated, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { useReduceMotion } from '~/lib/motion';

/**
 * A Pressable that shrinks a little while pressed and springs back, like the web app's buttons (they scale to .96 on press).
 * Use it for buttons and chips. Reduced motion turns the animation off.
 */
export function PressScale({ children, style, innerStyle, onPressIn, onPressOut, ...rest }: Omit<PressableProps, 'style' | 'children'> & { children: ReactNode; style?: StyleProp<ViewStyle>; innerStyle?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const to = (value: number) => Animated.timing(scale, { toValue: value, duration: reduce ? 0 : 120, useNativeDriver: true }).start();
  return (
    <Pressable
      {...rest}
      onPressIn={(e) => {
        to(0.96);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        to(1);
        onPressOut?.(e);
      }}
      style={style}
    >
      <Animated.View style={[{ transform: [{ scale }] }, innerStyle]}>{children}</Animated.View>
    </Pressable>
  );
}
