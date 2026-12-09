import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts, useTheme } from '~/lib/theme';
import type { StackAccount } from './CardStack';
import { Sheet } from './Sheet';

/** The chosen account as a card over two peeking ones. Tapping opens the list of accounts in a sheet. */
export function PaidFromPicker({ label, accounts, value, onChange }: { label: string; accounts: StackAccount[]; value: string | null; onChange: (id: string) => void }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const on = accounts.find((a) => a.id === value) ?? accounts[0];
  if (!on) return null;
  const behind = accounts.filter((a) => a.id !== on.id).slice(0, 2);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase' }}>{label}</Text>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${label}: ${on.name}. Tap to see all your accounts`} style={{ height: 64 + behind.length * 12 }}>
        {behind.map((a, i) => (
          <View key={a.id} style={[s.card, { position: 'absolute', backgroundColor: a.color, top: (behind.length - i) * 12, left: (behind.length - i) * 8, right: (behind.length - i) * 8, zIndex: i }]} />
        ))}
        <View style={[s.card, s.front, { backgroundColor: on.color }]}>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={[s.white, { fontFamily: fonts.display, fontSize: 15 }]}>{on.name}</Text>
            <Text numberOfLines={1} style={[s.white, { fontFamily: fonts.bodyBold, fontSize: 12, opacity: 0.85 }]}>{on.kind}</Text>
          </View>
          <Text style={[s.white, { fontFamily: fonts.display, fontSize: 15, fontVariant: ['tabular-nums'] }]}>{on.balanceText}</Text>
        </View>
      </Pressable>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Tap to see all your accounts</Text>
      {open ? (
        <Sheet title={label} icon="wallet-outline" onClose={() => setOpen(false)}>
          {accounts.map((a) => (
            <Pressable
              key={a.id}
              onPress={() => {
                onChange(a.id);
                setOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: a.id === on.id }}
              accessibilityLabel={[a.name, a.kind, a.balanceText].filter(Boolean).join(', ')}
              style={[s.card, s.tile, { backgroundColor: a.color, borderWidth: a.id === on.id ? 2 : 0, borderColor: c.ink }]}
            >
              <Text numberOfLines={1} style={[s.white, { fontFamily: fonts.display, fontSize: 15, flex: 1 }]}>{a.name}</Text>
              <Text style={[s.white, { fontFamily: fonts.display, fontSize: 15, fontVariant: ['tabular-nums'] }]}>{a.balanceText}</Text>
            </Pressable>
          ))}
        </Sheet>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { height: 64, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
  front: { position: 'absolute', left: 0, right: 0, top: 0, zIndex: 5, flexDirection: 'row', gap: 12 },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 12, position: 'relative' },
  white: { color: '#fff' },
});
