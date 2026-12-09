import { Ionicons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import 'expo-sqlite/localStorage/install';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { parseReminderState, popupDue, REMINDER_STORE_KEY, snooze, unreadCount, type ReminderState } from '@/lib/cards/inbox';
import type { CardReminder } from '@/lib/cards/reminders';
import type { IsoDate } from '@/lib/domain/dates';
import { useHide } from '~/lib/hide';
import { fonts, useTheme } from '~/lib/theme';

export const REMINDER_ICON = { due: 'card-outline', limit: 'speedometer-outline', statement: 'document-text-outline', fresh: 'refresh-outline', target: 'flag-outline' } as const;

export function loadReminderState(): ReminderState {
  try {
    return parseReminderState(localStorage.getItem(REMINDER_STORE_KEY));
  } catch {
    return parseReminderState(null);
  }
}
export function storeReminderState(s: ReminderState) {
  try {
    localStorage.setItem(REMINDER_STORE_KEY, JSON.stringify(s));
  } catch {}
}

/** The bell on Now: opens the Reminders screen, and once a day pops up the most urgent card reminder. `loans` = loans due, counted on the bell. */
export function ReminderBell({ reminders, loans = 0, today, onPay }: { reminders: CardReminder[]; loans?: number; today: IsoDate; onPay: (cardId: string) => void }) {
  const c = useTheme();
  const router = useRouter();
  const { hide } = useHide();
  const [popup, setPopup] = useState(() => popupDue(reminders, loadReminderState(), today));

  useEffect(() => {
    if (popup) storeReminderState({ ...loadReminderState(), popped: today });
  }, [popup, today]);

  const count = unreadCount(reminders, loadReminderState(), today) + loans;
  const mask = (text: string) => (hide ? text.replace(/₱[\d,.]*\d/g, '₱•••') : text);
  const button = (label: string, onPress: () => void, primary?: boolean) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={[s.btn, { backgroundColor: primary ? c.accent : c.soft }]}>
      <Text style={{ color: primary ? c.onAccent : c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );

  return (
    <>
      <Pressable onPress={() => router.push('/reminders' as Href)} accessibilityRole="button" accessibilityLabel={`Reminders, ${count} new`} hitSlop={6} style={[s.bell, { backgroundColor: c.soft }]}>
        <Ionicons name="notifications-outline" size={20} color={c.ink} />
        {count > 0 ? (
          <View style={[s.count, { backgroundColor: c.err }]}>
            <Text style={{ color: c.bg, fontFamily: fonts.bodyBold, fontSize: 11 }}>{count}</Text>
          </View>
        ) : null}
      </Pressable>

      {popup ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setPopup(null)}>
          <View style={s.veil}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setPopup(null)} accessibilityLabel="Close" />
            <View style={[s.pop, { backgroundColor: c.surface, borderColor: c.line }]}>
              <View style={{ alignItems: 'center', gap: 8 }}>
                <View style={[s.icon, { backgroundColor: c.tint }]}>
                  <Ionicons name={REMINDER_ICON[popup.type]} size={26} color={c.accentText} />
                </View>
                <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 20, textAlign: 'center' }}>{mask(popup.title)}</Text>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13, textAlign: 'center' }}>{mask(popup.text)}</Text>
              </View>
              {button('Record payment', () => {
                setPopup(null);
                onPay(popup.cardId);
              }, true)}
              {button('Remind me tomorrow', () => {
                storeReminderState(snooze(popup, loadReminderState(), today));
                setPopup(null);
              })}
              {button('See all reminders', () => {
                setPopup(null);
                router.push('/reminders' as Href);
              })}
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  bell: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  btn: { minHeight: 40, borderRadius: 999, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  veil: { flex: 1, backgroundColor: 'rgba(5,10,18,0.62)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  pop: { width: '100%', maxWidth: 320, borderRadius: 14, borderWidth: 1, padding: 16, gap: 10 },
});
