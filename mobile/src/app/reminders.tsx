import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { cardView } from '@/lib/accounts/v13';
import { stableColor } from '@/lib/accounts/order';
import { loadCards } from '@/lib/cards/load';
import { isRead, markAllRead, shownReminders, snooze, unreadCount } from '@/lib/cards/inbox';
import { cardReminders, type CardReminder } from '@/lib/cards/reminders';
import { money } from '@/lib/domain/money';
import { dueBadge, promptDetail } from '@/lib/lending/forms';
import { loadLinkable } from '@/lib/lending/load';
import type { Loan } from '@/lib/lending/model';
import { loadNow } from '@/lib/now/load';
import type { StackAccount } from '~/components/CardStack';
import { PaydaySheet } from '~/components/Payday';
import { CardReminderSheet, LoanReminderSheet } from '~/components/ReminderSheet';
import { loadReminderState, REMINDER_ICON, storeReminderState } from '~/components/Reminders';
import { Card, Notice, Screen } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

const CARD_COLORS = ['#2F5BD7', '#087A5A', '#B03030', '#7A3FB8', '#0F7A95', '#B83A86'];

type Open = { kind: 'loan'; loan: Loan } | { kind: 'card'; reminder: CardReminder } | { kind: 'pay' } | null;

export default function Reminders() {
  const c = useTheme();
  const router = useRouter();
  const { hide } = useHide();
  const [state, setState] = useState(loadReminderState);
  const [open, setOpen] = useState<Open>(null);
  // Coming back from the payslip builder opens the sheet on the account step.
  const backFromSlip = useLocalSearchParams<{ pay?: string }>().pay === 'acct';
  const closePay = () => {
    setOpen(null);
    if (backFromSlip) router.setParams({ pay: '' });
  };
  const { data, error, refreshing, reload } = useLoad(async () => {
    const now = await loadNow(supabase);
    if (now.kind !== 'ready') return { now, cards: [], paybacks: [] };
    // A card that cannot be worked out must not take the screen down.
    const cards = (await loadCards(supabase, now.today).catch(() => ({ cards: [] }))).cards;
    const paybacks = now.dueLoans.length > 0 ? await loadLinkable(supabase, 'in') : [];
    return { now, cards, paybacks };
  });

  const update = (next: ReturnType<typeof loadReminderState>) => {
    storeReminderState(next);
    setState(next);
  };
  const mask = (text: string) => (hide ? text.replace(/₱[\d,.]*\d/g, '₱•••') : text);
  const back = (
    <Pressable onPress={() => router.back()} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 14 }}>‹ Back</Text>
    </Pressable>
  );

  if (!data || data.now.kind !== 'ready') {
    return (
      <Screen title="Reminders" refreshing={refreshing} onRefresh={reload}>
        {back}
        <Notice tone={error ? 'error' : undefined}>{error ?? (data ? 'Finish setting up Now to see reminders.' : 'Loading…')}</Notice>
      </Screen>
    );
  }

  const now = data.now;
  const today = now.today;
  const reminders = cardReminders(data.cards, today);
  const list = shownReminders(reminders, state, today);
  const unread = unreadCount(reminders, state, today);
  const stack: StackAccount[] = now.accounts.map((a) => ({
    id: a.id,
    name: a.name,
    kind: a.kind,
    color: a.color ?? stableColor(a.id, CARD_COLORS),
    balanceText: peso(cardView(a.kind, a.balance).figure, hide),
  }));
  const goCard = (card: string, pay: '0' | '1') => router.navigate({ pathname: '/accounts', params: { card, pay, at: String(new Date().getTime()) } });
  const empty = !now.payday && now.dueLoans.length === 0 && list.length === 0;

  const row = (key: string, icon: keyof typeof Ionicons.glyphMap, title: string, detail: string, pill: string, hot: boolean, unreadRow: boolean, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${detail}. ${pill}`}>
      <Card style={s.item}>
        <View style={[s.tile, { backgroundColor: hot ? c.errTint : c.tint }]}>
          <Ionicons name={icon} size={20} color={hot ? c.err : c.accentText} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: unreadRow ? c.ink : c.muted, fontFamily: unreadRow ? fonts.bodyBold : fonts.body, fontSize: 15 }}>{title}</Text>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>{detail}</Text>
        </View>
        <View style={[s.pill, { backgroundColor: hot ? c.errTint : c.tint }]}>
          <Text style={{ color: hot ? c.err : c.accentText, fontFamily: fonts.bodyBold, fontSize: 12 }}>{pill}</Text>
        </View>
      </Card>
    </Pressable>
  );

  const picked = open?.kind === 'card' ? open.reminder : null;
  const remaining = picked ? (data.cards.find((x) => x.id === picked.cardId)?.periods[1]?.remaining ?? data.cards.find((x) => x.id === picked.cardId)?.owed ?? 0) : 0;

  return (
    <Screen title="Reminders" refreshing={refreshing} onRefresh={reload}>
      <View style={s.between}>
        {back}
        {unread > 0 ? (
          <Pressable onPress={() => update(markAllRead(list, state))} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 14 }}>Mark all read</Text>
          </Pressable>
        ) : null}
      </View>
      {empty ? <Notice>Nothing to remind you about.</Notice> : null}
      {now.payday
        ? row('payday', 'cash-outline', 'Pay arrived?', `${now.payday.cutoff === 'first' ? '1st' : '2nd'} cutoff · ${peso(now.payday.amount, hide)}`, 'To confirm', false, true, () => setOpen({ kind: 'pay' }))
        : null}
      {now.dueLoans.map((loan) => {
        const badge = dueBadge(loan, today);
        return row(loan.id, 'return-up-back-outline', `${loan.borrower} owes you`, mask(promptDetail(loan)), badge.text, badge.late, true, () => setOpen({ kind: 'loan', loan }));
      })}
      {list.map((r) =>
        row(r.key, REMINDER_ICON[r.type], mask(r.title), mask(r.detail), r.tone === 'warn' ? 'Act soon' : 'Info', r.tone === 'warn', !isRead(r, state), () => {
          update(markAllRead([r], state));
          if (r.type === 'due') setOpen({ kind: 'card', reminder: r });
          else goCard(r.cardId, '0');
        }),
      )}

      {(open?.kind === 'pay' || backFromSlip) && now.payday ? (
        <PaydaySheet
          payday={now.payday}
          stack={stack}
          first={backFromSlip ? 'acct' : 'ask'}
          onEdit={() => {
            setOpen(null);
            router.push({ pathname: '/plan/salary', params: { tab: 'payslip', month: now.payday!.month, cut: now.payday!.cutoff, from: 'pay' } });
          }}
          onClose={closePay}
          onSaved={() => {
            closePay();
            void reload();
          }}
        />
      ) : null}
      {open?.kind === 'loan' ? (
        <LoanReminderSheet
          loan={open.loan}
          ctx={{ choices: data.paybacks, accounts: now.accounts.map((a) => ({ id: a.id, name: a.name })), categories: now.spendCategories, today, paydays: now.paydays }}
          stack={stack}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            void reload();
          }}
        />
      ) : null}
      {picked ? (
        <CardReminderSheet
          title={`${picked.card} bill`}
          sub={mask(picked.detail)}
          remaining={money(remaining)}
          onPay={() => {
            setOpen(null);
            goCard(picked.cardId, '1');
          }}
          onSeeCard={() => {
            setOpen(null);
            goCard(picked.cardId, '0');
          }}
          onLater={() => {
            update(snooze(picked, loadReminderState(), today));
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
});
