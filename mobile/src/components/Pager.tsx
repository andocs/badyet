import { StyleSheet, Text, View } from 'react-native';
import { PressScale } from '~/components/PressScale';
import { fonts, useTheme } from '~/lib/theme';

/** "‹ 1–10 of 34 ›" under a list. Draws nothing when everything fits on one page. `page` starts at 1. Same look as the web app's pager. */
export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (page: number) => void }) {
  const c = useTheme();
  if (total <= size) return null;
  const last = Math.ceil(total / size);
  const step = (to: number, label: string, glyph: string) => (
    <PressScale
      onPress={() => onPage(to)}
      disabled={to < 1 || to > last}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      innerStyle={[s.btn, { backgroundColor: c.soft, opacity: to < 1 || to > last ? 0.4 : 1 }]}
    >
      <Text style={{ color: c.ink, fontSize: 20, fontFamily: fonts.bodyBold }}>{glyph}</Text>
    </PressScale>
  );
  return (
    <View style={[s.row, { borderTopColor: c.line }]}>
      {step(page - 1, 'Previous page', '‹')}
      <Text accessibilityLiveRegion="polite" style={{ color: c.muted, fontSize: 13, fontFamily: fonts.bodyBold }}>
        {(page - 1) * size + 1}–{Math.min(total, page * size)} of {total}
      </Text>
      {step(page + 1, 'Next page', '›')}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, marginTop: 4 },
  btn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
