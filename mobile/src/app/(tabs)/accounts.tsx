import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { KIND_LABEL, KIND_ORDER } from '@/lib/accounts/order';
import { creditAvailable, creditOwed } from '@/lib/accounts/v13';
import { money, sum } from '@/lib/domain/money';
import { shortDate } from '@/lib/now/format';
import { manilaDate } from '@/lib/now/summary';
import { AccountDetailSheet, CardAccountSheet } from '~/components/AccountDetailSheet';
import { AddAccountSheet, EditAccountSheet, MoveSheet, ReconcileSheet } from '~/components/AccountSheets';
import { AccountTile, TileSkeleton } from '~/components/AccountTile';
import { CardSettingsSheet } from '~/components/CardBilling';
import { PressScale } from '~/components/PressScale';
import { TransferSheet } from '~/components/TransferSheet';
import { useToast } from '~/components/Toast';
import { loadCards } from '@/lib/cards/load';
import { isoDate } from '@/lib/domain/dates';
import { todayManila } from '@/lib/plans/validate';
import { Amount, Notice, Screen } from '~/components/ui';
import { loadAccounts, type AccountCard } from '~/lib/accounts';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

const KIND: Record<string, string> = { ewallet: 'E-wallet', debit: 'Debit', savings: 'Savings', credit: 'Credit', cash: 'Cash' };
const kindLabel = (a: AccountCard) => `${KIND[a.kind] ?? a.kind}${a.last4 ? ` ·· ${a.last4}` : ''}`;

/** One coloured card, like the web: name, kind, balance, and when it was last confirmed. */
function Tile({ a, onPress }: { a: AccountCard; onPress: () => void }) {
  const { hide } = useHide();
  const owed = a.kind === 'credit';
  const avail = owed ? creditAvailable(a.balance, a.credit_limit === null ? null : money(a.credit_limit)) : null;
  let sub = 'No balance set yet';
  if (owed) sub = avail !== null ? 'Available ' + peso(avail, hide) : 'owed';
  else if (a.latest) sub = 'Confirmed ' + shortDate(manilaDate(a.latest.asOf));
  const balance = peso(owed ? creditOwed(a.balance) : a.balance, hide) + (owed && !hide ? ' owed' : '');
  return <AccountTile name={a.name} kind={kindLabel(a)} color={a.color} fund={!!a.fund} balanceText={balance} sub={sub} onPress={onPress} />;
}

/** The cards of one list, one per row, in a group for each kind of account (e-wallets, debit, credit cards, savings, cash). */
function Grouped({ list, onOpen }: { list: AccountCard[]; onOpen: (id: string) => void }) {
  const c = useTheme();
  return (
    <View style={{ gap: 20 }}>
      {KIND_ORDER.map((k) => {
        const inKind = list.filter((a) => a.kind === k);
        if (inKind.length === 0) return null;
        return (
          <View key={k} style={{ gap: 10 }}>
            <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 12, letterSpacing: 0.5 }}>
              {(KIND_LABEL[k] ?? k).toUpperCase()} · {inKind.length}
            </Text>
            <View style={s.list}>
              {inKind.map((a) => (
                <Tile key={a.id} a={a} onPress={() => onOpen(a.id)} />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export default function Accounts() {
  const c = useTheme();
  const router = useRouter();
  const { data, error, refreshing, reload } = useLoad(() => loadAccounts(supabase));
  const cards = useLoad(() => loadCards(supabase, isoDate(todayManila())));
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'reconcile' | 'transfer' | 'card' | 'pay' | 'add' | 'edit' | null>(null);
  // A card reminder on Now links here: open that card, or its payment form. `at` makes each tap a new link.
  const link = useLocalSearchParams<{ card?: string; pay?: string; at?: string }>();
  const [followed, setFollowed] = useState<string | undefined>(undefined);
  if (link.card && link.at !== followed) {
    setFollowed(link.at);
    setOpenId(link.card);
    setSheet(link.pay === '1' ? 'pay' : null);
  }
  const all = data ? [...data.spending, ...data.funds] : [];
  const open = all.find((a) => a.id === openId) ?? null;
  const card = cards.data?.cards.find((x) => x.id === openId) ?? null;
  // What "Pay in full" pays: what is left of the last statement, or everything owed when no statement is waiting.
  const statement = card?.periods[1];
  const cardDue = !card ? undefined : statement && statement.remaining > 0 ? { amount: statement.remaining, label: `Left on the ${shortDate(statement.end)} statement` } : { amount: Math.max(0, card.owed), label: 'Owed now' };
  // The toast comes after the sheet is gone: a native modal draws above it.
  const toast = useToast();
  const done = (message: string) => {
    setSheet(null);
    setOpenId(null);
    toast(message);
    void reload();
    void cards.reload();
  };

  return (
    <Screen
      title="Accounts"
      heroEye
      refreshing={refreshing}
      onRefresh={reload}
      action={
        data && all.length > 1 ? (
          <PressScale onPress={() => setSheet('transfer')} accessibilityRole="button" accessibilityLabel="Transfer between accounts" innerStyle={[s.transfer, { backgroundColor: c.accent }]}>
            <Ionicons name="swap-horizontal-outline" size={16} color={c.onAccent} />
            <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 13 }}>Transfer</Text>
          </PressScale>
        ) : undefined
      }
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? (
        <View style={s.list} accessibilityLabel="Loading accounts" accessibilityRole="progressbar">
          {[0, 1, 2].map((i) => (
            <TileSkeleton key={i} color={c.soft} />
          ))}
        </View>
      ) : null}
      {data ? (
        <>
          <Hero total={data.total} spending={sum(data.spending.filter((a) => a.kind !== 'credit').map((a) => a.balance))} funds={sum(data.funds.map((a) => a.balance))} pending={data.pendingCount} onInbox={() => router.push('/inbox')} />

          {data.spending.length > 0 ? (
            <View style={{ gap: 12 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>Spending accounts</Text>
              <Grouped list={data.spending} onOpen={setOpenId} />
            </View>
          ) : null}

          {data.funds.length > 0 ? (
            <View style={{ gap: 12 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>Fund accounts</Text>
              <Grouped list={data.funds} onOpen={setOpenId} />
            </View>
          ) : null}

          {data.spending.length + data.funds.length === 0 ? <Notice>No accounts yet. Add your first one with the button below.</Notice> : null}
          <PressScale onPress={() => setSheet('add')} accessibilityRole="button" innerStyle={[s.add, { backgroundColor: c.accent }]}>
            <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>+ Add account</Text>
          </PressScale>
        </>
      ) : null}
      {card && sheet === 'card' ? <CardSettingsSheet card={card} onClose={() => setSheet(null)} onSaved={() => done('Card settings saved.')} /> : null}
      {open && !sheet && card && open.kind === 'credit' ? (
        <CardAccountSheet a={open} card={card} onClose={() => setOpenId(null)} onReconcile={() => setSheet('reconcile')} onEditAccount={() => setSheet('edit')} onEdit={() => setSheet('card')} onPay={() => setSheet('pay')} />
      ) : null}
      {open && !sheet && !(card && open.kind === 'credit') ? <AccountDetailSheet a={open} onClose={() => setOpenId(null)} onReconcile={() => setSheet('reconcile')} onEditAccount={() => setSheet('edit')} onSaved={done} /> : null}
      {open && sheet === 'edit' ? <EditAccountSheet a={open} onClose={() => setSheet(null)} onSaved={done} /> : null}
      {open && sheet === 'reconcile' ? <ReconcileSheet a={open} onClose={() => setSheet(null)} onSaved={done} /> : null}
      {open && sheet === 'pay' ? <MoveSheet accounts={all} from={open} to={open.id} due={cardDue} onClose={() => setSheet(null)} onSaved={done} /> : null}
      {sheet === 'transfer' ? <TransferSheet accounts={all} onClose={() => setSheet(null)} onSaved={done} /> : null}
      {sheet === 'add' ? <AddAccountSheet onClose={() => setSheet(null)} onSaved={done} /> : null}
    </Screen>
  );
}

/** What you have right now, with the eye to the right of the amount and a chip each for spending, funds and the Inbox. */
function Hero({ total, spending, funds, pending, onInbox }: { total: ReturnType<typeof money>; spending: ReturnType<typeof money>; funds: ReturnType<typeof money>; pending: number; onInbox: () => void }) {
  const c = useTheme();
  const { hide, toggle } = useHide();
  const chip = { color: '#e8eef7', fontFamily: fonts.bodyBold, fontSize: 12 } as const;
  return (
    <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
      <Text style={{ color: '#bfe9dc', fontFamily: fonts.bodyBold, fontSize: 13 }}>What I have right now</Text>
      <View style={s.heroTop}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Amount value={total} fit style={{ color: '#ffffff', fontFamily: fonts.display, fontSize: 32, lineHeight: 40 }} />
        </View>
        <Pressable onPress={toggle} accessibilityRole="switch" accessibilityState={{ checked: hide }} accessibilityLabel="Hide amounts" hitSlop={8} style={[s.eye, { backgroundColor: hide ? c.accent : 'rgba(255,255,255,0.18)' }]}>
          <Ionicons name={hide ? 'eye-off-outline' : 'eye-outline'} size={18} color={hide ? c.onAccent : '#fff'} />
        </Pressable>
      </View>
      <View style={s.chips}>
        <View style={s.chip}>
          <Text style={chip}>Spending {peso(spending, hide)}</Text>
        </View>
        <View style={s.chip}>
          <Text style={chip}>Funds {peso(funds, hide)}</Text>
        </View>
        {pending > 0 ? (
          <Pressable onPress={onInbox} accessibilityRole="button" style={s.chip}>
            <Text style={chip}>{pending} pending in Inbox</Text>
          </Pressable>
        ) : null}
      </View>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  list: { gap: 14 },
  hero: { borderRadius: 14, padding: 16, gap: 4, overflow: 'hidden' },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  eye: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: 'rgba(255,255,255,0.14)' },
  transfer: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, borderRadius: 999, paddingHorizontal: 14 },
  add: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
