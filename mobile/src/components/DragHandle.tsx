import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import { useTheme } from '~/lib/theme';

type Props = {
  label: string;
  onStart: () => void;
  onMove: (dy: number) => void;
  onEnd: () => void;
  /** Accessible alternative: move one step up (-1) or down (1). */
  onStep: (d: -1 | 1) => void;
};

/** A 44dp-wide drag handle. Reports vertical drag distance; refuses to give up the gesture so the ScrollView stays put. */
export function DragHandle({ label, onStart, onMove, onEnd, onStep }: Props) {
  const c = useTheme();
  const cb = useRef({ onStart, onMove, onEnd });
  useEffect(() => {
    cb.current = { onStart, onMove, onEnd };
  });
  // eslint-disable-next-line react-hooks/refs -- the handlers read cb.current only when a touch happens, never while rendering.
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => cb.current.onStart(),
      onPanResponderMove: (_, g) => cb.current.onMove(g.dy),
      onPanResponderRelease: () => cb.current.onEnd(),
      onPanResponderTerminate: () => cb.current.onEnd(),
    }),
  );
  return (
    <View
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityActions={[
        { name: 'moveUp', label: 'Move up' },
        { name: 'moveDown', label: 'Move down' },
      ]}
      onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'moveUp' ? -1 : 1)}
      hitSlop={{ top: 8, bottom: 8 }}
      style={{ width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' }}
    >
      <Ionicons name="reorder-two-outline" size={24} color={c.muted} />
    </View>
  );
}
