import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useHide } from '~/lib/hide';
import { fonts, useTheme } from '~/lib/theme';

/** The gradient band with the amount typed into it and the hide-amounts eye at its right. */
export function AmountHero({ value, onChangeText, note }: { value: string; onChangeText: (v: string) => void; note: string }) {
  const c = useTheme();
  const { hide, toggle } = useHide();
  return (
    <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.band}>
      <Text style={[s.key, { fontFamily: fonts.bodyBold }]}>AMOUNT (₱)</Text>
      <View style={s.row}>
        <TextInput value={value} onChangeText={onChangeText} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor="rgba(232,238,247,0.45)" accessibilityLabel="Amount in pesos" style={[s.value, { fontFamily: fonts.display }]} />
        <Pressable onPress={toggle} accessibilityRole="switch" accessibilityState={{ checked: hide }} accessibilityLabel="Hide amounts" hitSlop={8} style={[s.eye, { backgroundColor: hide ? c.accent : 'rgba(255,255,255,0.18)' }]}>
          <Ionicons name={hide ? 'eye-off-outline' : 'eye-outline'} size={18} color={hide ? c.onAccent : '#fff'} />
        </Pressable>
      </View>
      <Text style={[s.note, { fontFamily: fonts.bodyBold }]}>{note}</Text>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  band: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, gap: 2 },
  key: { color: '#B9C9DD', fontSize: 12, letterSpacing: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  value: { flex: 1, color: '#E8EEF7', fontSize: 34, minHeight: 52, borderBottomWidth: 2, borderBottomColor: 'rgba(255,255,255,0.3)', paddingVertical: 4, paddingHorizontal: 0, fontVariant: ['tabular-nums'] },
  eye: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  note: { color: '#D3EFE6', fontSize: 12, marginTop: 4 },
});
