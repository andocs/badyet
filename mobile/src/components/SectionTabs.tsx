import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts, useTheme } from '~/lib/theme';

export type SectionTab = { label: string; href: Href };

/**
 * The underlined tabs under the title of Debts (Loans, Lending) and Savings (Funds, Forecast): the same look as the web app's.
 * Each tab is its own page, so tapping one opens that page.
 */
export function SectionTabs({ tabs, current }: { tabs: SectionTab[]; current: number }) {
  const c = useTheme();
  return (
    <View style={[s.row, { borderBottomColor: c.line }]} accessibilityRole="tablist">
      {tabs.map((t, i) => (
        <Pressable
          key={t.label}
          onPress={() => i !== current && router.navigate(t.href)}
          accessibilityRole="tab"
          accessibilityState={{ selected: i === current }}
          style={[s.tab, { borderBottomColor: i === current ? c.accent : 'transparent' }]}
        >
          <Text style={{ color: i === current ? c.accentText : c.muted, fontFamily: fonts.bodyBold, fontSize: 15 }}>{t.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, gap: 4 },
  tab: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderBottomWidth: 3, marginBottom: -StyleSheet.hairlineWidth },
});
