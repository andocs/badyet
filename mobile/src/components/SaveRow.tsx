import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { fonts, useTheme } from '~/lib/theme';
import { PressScale } from './PressScale';

/** The sheet's button row: Save on the left, and a second action to its right (red and tinted when it removes something). */
export function SaveRow({ onSave, busy, saveLabel = 'Save', problem, side }: { onSave: () => void; busy?: boolean; saveLabel?: string; problem?: string | null; side?: { label: string; onPress: () => void; danger?: boolean } }) {
  const c = useTheme();
  const failed = !!problem && !busy;
  return (
    <View style={{ gap: 10 }}>
      {failed ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
      <View style={s.row}>
        <PressScale onPress={onSave} disabled={busy} accessibilityRole="button" style={{ flex: 1 }} innerStyle={[s.btn, s.inline, { backgroundColor: c.accent, opacity: busy ? 0.8 : 1 }]}>
          {busy ? <ActivityIndicator size="small" color={c.onAccent} /> : null}
          <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>{busy ? 'Saving…' : failed ? 'Try again' : saveLabel}</Text>
        </PressScale>
        {side ? (
          <PressScale onPress={side.onPress} disabled={busy} accessibilityRole="button" innerStyle={[s.btn, { backgroundColor: side.danger ? c.errTint : c.soft }]}>
            <Text style={{ color: side.danger ? c.err : c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{side.label}</Text>
          </PressScale>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, alignItems: 'stretch' },
  inline: { flexDirection: 'row', gap: 8 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
