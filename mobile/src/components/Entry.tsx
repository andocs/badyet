import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SlideSwitch } from '~/components/SlideSwitch';
import { fonts, useTheme } from '~/lib/theme';

export type TxType = 'spend' | 'transfer' | 'refund' | 'payback';

const TYPES = [
  { value: 'spend', label: 'Spend', icon: 'card-outline' },
  { value: 'transfer', label: 'Transfer', icon: 'swap-horizontal' },
  { value: 'refund', label: 'Refund', icon: 'return-up-back' },
  { value: 'payback', label: 'Payback', icon: 'arrow-down-circle-outline' },
] as const;

/** What kind of movement this is. It is a switch of its own, never one of the categories. */
export function TypeSwitch({ value, onChange }: { value: TxType; onChange: (value: TxType) => void }) {
  const c = useTheme();
  return (
    <SlideSwitch
      label="Type"
      compact
      value={value}
      onChange={(v) => onChange(v as TxType)}
      options={TYPES.map((t) => ({ value: t.value, label: t.label, icon: <Ionicons name={t.icon} size={15} color={value === t.value ? c.onAccent : c.muted} /> }))}
    />
  );
}

/** The gradient band with the amount typed into it. */
export function AmountBand({ value, onChangeText, note }: { value: string; onChangeText: (v: string) => void; note: string }) {
  const c = useTheme();
  return (
    <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.band}>
      <Text style={[s.key, { fontFamily: fonts.bodyBold }]}>AMOUNT (₱)</Text>
      <TextInput value={value} onChangeText={onChangeText} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor="rgba(232,238,247,0.45)" accessibilityLabel="Amount in pesos" style={[s.value, { fontFamily: fonts.display }]} />
      <Text style={[s.note, { fontFamily: fonts.bodyBold }]}>{note}</Text>
    </LinearGradient>
  );
}

export function SwitchRow({ label, note, value, onChange }: { label: string; note?: string; value: boolean; onChange: (v: boolean) => void }) {
  const c = useTheme();
  return (
    <View style={s.row}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{label}</Text>
        {note ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{note}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: c.accent, false: c.line }} thumbColor={c.ink} accessibilityLabel={label} />
    </View>
  );
}

const s = StyleSheet.create({
  band: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, gap: 2 },
  key: { color: '#B9C9DD', fontSize: 12, letterSpacing: 0.6 },
  value: { color: '#E8EEF7', fontSize: 32, minHeight: 52, borderBottomWidth: 2, borderBottomColor: 'rgba(255,255,255,0.3)', paddingVertical: 4, paddingHorizontal: 0, fontVariant: ['tabular-nums'] },
  note: { color: '#D3EFE6', fontSize: 12, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
