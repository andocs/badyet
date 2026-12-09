import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts, useTheme } from '~/lib/theme';
import { PressScale } from './PressScale';

const PALETTE = ['#3e5fb8', '#a56f0c', '#0f7f66', '#7a52b8', '#b0306a', '#b0302f'];

/** A steady colour per name, so the same shop always gets the same avatar. */
export function avatarColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return PALETTE[h % PALETTE.length]!;
}

/** A round letter in the shop's colour. */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: avatarColor(name), alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: size * 0.42 }}>{(name.trim()[0] ?? '?').toUpperCase()}</Text>
    </View>
  );
}

/** A details sheet: avatar, name and a line under it, an optional edit button beside close, a scrolling body and a footer that stays put. */
export function DetailSheet({ name, meta, onClose, onEdit, children, footer }: { name: string; meta: string; onClose: () => void; onEdit?: () => void; children: ReactNode; footer?: ReactNode }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: c.surface, borderColor: c.line, paddingBottom: insets.bottom + 16 }]}>
        <View style={[s.grab, { backgroundColor: c.line }]} />
        <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={s.head}>
            <Avatar name={name} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{name}</Text>
              <Text numberOfLines={2} style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>{meta}</Text>
            </View>
            {onEdit ? (
              <PressScale onPress={onEdit} accessibilityRole="button" accessibilityLabel="Edit" innerStyle={[s.round, { backgroundColor: c.soft }]}>
                <Ionicons name="create-outline" size={19} color={c.ink} />
              </PressScale>
            ) : null}
            <PressScale onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" innerStyle={[s.round, { backgroundColor: c.soft }]}>
              <Ionicons name="close" size={20} color={c.ink} />
            </PressScale>
          </View>
          {children}
        </ScrollView>
        {footer}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, padding: 16, gap: 12 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
