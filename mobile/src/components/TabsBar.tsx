import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts, useTheme } from '~/lib/theme';

/** The web's page tabs: plain words over a thin line, the chosen one in the accent colour with an accent underline. */
export function TabsBar<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const c = useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[s.row, { borderBottomColor: c.line }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[s.tab, { borderBottomColor: on ? c.accent : 'transparent' }]} hitSlop={{ top: 6, bottom: 6 }}>
            <Text style={{ color: on ? c.accentText : c.muted, fontFamily: fonts.displayBold, fontSize: 16 }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 24, borderBottomWidth: 1 },
  tab: { paddingVertical: 12, paddingHorizontal: 2, borderBottomWidth: 3, marginBottom: -1 },
});
