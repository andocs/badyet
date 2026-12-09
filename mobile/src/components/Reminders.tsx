import { Ionicons } from '@expo/vector-icons';
import 'expo-sqlite/localStorage/install';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { isRead, markAllRead, parseReminderState, popupDue, REMINDER_STORE_KEY, shownReminders, snooze, unreadCount, type ReminderState } from '@/lib/cards/inbox';
import type { CardReminder } from '@/lib/cards/reminders';
import type { IsoDate } from '@/lib/domain/dates';
import { Sheet } from '~/components/Sheet';
import { useHide } from '~/lib/hide';
import { fonts, useTheme } from '~/lib/theme';

const MARK = { due: '!', limit: '%', statement: 'i', fresh: 'i', target: '★' } as const;
const TINT = { due: '#B03030', limit: '#C08A12', statement: '#64748B', fresh: '#64748B', target: '#7A3FB8' } as const;

function load(): ReminderState {
  try {
    return parseReminderState(localStorage.getItem(REMINDER_STORE_KEY));
  } catch {
    return parseReminderState(null);
  }
}
function store(s: ReminderState) {
  try {
    localStorage.setItem(REMINDER_STORE_KEY, JSON.stringify(s));
  } catch {}
}

/** The bell on Now: the list of card reminders, and once a day a pop-up for the most urgent one. */
export function ReminderBell({ reminders, today, onPay, onCard }: { reminders: CardReminder[]; today: IsoDate; onPay: (cardId: string) => void; onCard: (cardId: string) => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const [state, setState] = useState(load);
  const [open, setOpen] = useState(false);
  const [popup, setPopup] = useState(() => popupDue(reminders, load(), today));

  useEffect(() => {
    if (popup) store({ ...load(), popped: today });
  }, [popup, today]);

  const update = (change: (s: ReminderState) => ReminderState) => {
    const next = change(load());
    store(next);
    setState(next);
  };
  const list = shownReminders(reminders, state, today);
  const count = unreadCount(reminders, state, today);
  const more = list.length - 1;
  const mask = (text: string) => (hide ? text.replace(/₱[\d,.]*\d/g, '₱•••') : text);
  const go = (to: (cardId: string) => void, r: CardReminder) => {
    setOpen(false);
    setPopup(null);
    to(r.cardId);
  };
  const button = (label: string, onPress: () => void, primary?: boolean) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={[s.btn, { backgroundColor: primary ? c.accent : c.soft }]}>
      <Text style={{ color: primary ? c.onAccent : c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
  const icon = (r: CardReminder, size: number) => (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: TINT[r.type], alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: size * 0.4 }}>{MARK[r.type]}</Text>
    </View>
  );

  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`Reminders, ${count} new`} hitSlop={6} style={[s.bell, { backgroundColor: c.soft }]}>
        <Ionicons name="notifications-outline" size={20} color={c.ink} />
        {count > 0 ? (
          <View style={[s.count, { backgroundColor: c.err }]}>
            <Text style={{ color: c.bg, fontFamily: fonts.bodyBold, fontSize: 11 }}>{count}</Text>
          </View>
        ) : null}
      </Pressable>

      {open ? (
        <Sheet title="Reminders" onClose={() => setOpen(false)}>
          {count > 0 ? <View style={s.row}>{button('Mark all read', () => update((x) => markAllRead(list, x)))}</View> : null}
          {list.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>Nothing to remind you about.</Text> : null}
          {list.map((r) => (
            <View key={r.key} style={[s.item, { borderTopColor: c.line }]}>
              {icon(r, 34)}
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: isRead(r, state) ? c.muted : c.ink, fontFamily: isRead(r, state) ? fonts.body : fonts.bodyBold, fontSize: 14 }}>{mask(r.title)}</Text>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{mask(r.detail)}</Text>
                <View style={[s.row, { marginTop: 4 }]}>
                  {r.type === 'due' ? button('Record payment', () => go(onPay, r), true) : button('See card', () => go(onCard, r))}
                  {button('Later', () => update((x) => snooze(r, x, today)))}
                </View>
              </View>
            </View>
          ))}
        </Sheet>
      ) : null}

      {popup ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setPopup(null)}>
          <View style={s.veil}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setPopup(null)} accessibilityLabel="Close" />
            <View style={[s.pop, { backgroundColor: c.surface, borderColor: c.line }]}>
              <View style={{ alignItems: 'center', gap: 8 }}>
                {icon(popup, 56)}
                <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 20, textAlign: 'center' }}>{mask(popup.title)}</Text>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13, textAlign: 'center' }}>{mask(popup.text)}</Text>
              </View>
              {button('Record payment', () => go(onPay, popup), true)}
              {button('Remind me tomorrow', () => {
                update((x) => snooze(popup, x, today));
                setPopup(null);
              })}
              {more > 0 ? (
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12, textAlign: 'center' }}>
                  {more} more {more === 1 ? 'reminder' : 'reminders'} under the bell
                </Text>
              ) : null}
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
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  item: { flexDirection: 'row', gap: 10, borderTopWidth: 1, paddingTop: 10 },
  btn: { minHeight: 40, borderRadius: 999, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  veil: { flex: 1, backgroundColor: 'rgba(5,10,18,0.62)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  pop: { width: '100%', maxWidth: 320, borderRadius: 14, borderWidth: 1, padding: 16, gap: 10 },
});
