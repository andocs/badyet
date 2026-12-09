import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts, useTheme } from '~/lib/theme';

/** Round ‹ › buttons with the month centred between them. Shared by History and Budget. */
export function MonthStepper({ label, onPrev, onNext, prevDisabled = false, nextDisabled = false, prevLabel = 'Previous month', nextLabel = 'Next month' }: { label: string; onPrev: () => void; onNext: () => void; prevDisabled?: boolean; nextDisabled?: boolean; prevLabel?: string; nextLabel?: string }) {
  const c = useTheme();
  return (
    <View style={s.stepper}>
      <Step label={prevLabel} sign="‹" disabled={prevDisabled} onPress={onPrev} />
      <Text style={{ flex: 1, textAlign: 'center', color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{label}</Text>
      <Step label={nextLabel} sign="›" disabled={nextDisabled} onPress={onNext} />
    </View>
  );
}

function Step({ label, sign, disabled, onPress }: { label: string; sign: string; disabled: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} style={[s.step, { backgroundColor: c.soft, borderColor: c.line, opacity: disabled ? 0.4 : 1 }]}>
      <Text style={{ color: c.ink, fontSize: 20 }}>{sign}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
