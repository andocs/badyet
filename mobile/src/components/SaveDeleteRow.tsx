import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { PressScale } from '~/components/PressScale';
import { fonts, useTheme } from '~/lib/theme';

/** The footer of an edit sheet: Save on the left, and Delete (red tint) or Reset (plain) to its right. The problem, if any, sits above. */
export function SaveDeleteRow({ onSave, busy, problem, saveLabel = 'Save', side }: { onSave: () => void; busy?: boolean; problem?: string | null; saveLabel?: string; side?: { label: string; onPress: () => void; danger?: boolean } }) {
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
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  inline: { flexDirection: 'row', gap: 8 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
