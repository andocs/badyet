import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';
import { useHide } from '~/lib/hide';
import { useTheme } from '~/lib/theme';

/** The hide-amounts eye that sits right of a hero amount (the screen passes `heroEye` so its header has none). */
export function HeroEye() {
  const c = useTheme();
  const { hide, toggle } = useHide();
  return (
    <Pressable onPress={toggle} accessibilityRole="switch" accessibilityState={{ checked: hide }} accessibilityLabel="Hide amounts" hitSlop={8} style={[s.eye, { backgroundColor: hide ? c.accent : 'rgba(255,255,255,0.18)' }]}>
      <Ionicons name={hide ? 'eye-off-outline' : 'eye-outline'} size={18} color={hide ? c.onAccent : '#fff'} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  eye: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
