import { randomUUID } from 'expo-crypto';
import { useNetworkState } from 'expo-network';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useConfirm } from '~/components/Confirm';
import { Dropdown } from '~/components/Dropdown';
import { isoDate } from '@/lib/domain/dates';
import { money, parsePesos } from '@/lib/domain/money';
import { splitBill, type SplitRow } from '@/lib/lending/split';
import { relativeDay, timeLabel } from '@/lib/now/format';
import { manilaDate } from '@/lib/now/summary';
import { todayManila } from '@/lib/plans/validate';
import { checkDraft, newDraft, type BillDraft } from '@/lib/split/draft';
import { CardStack } from '~/components/CardStack';
import { AmountBand, SwitchRow, TypeSwitch, type TxType } from '~/components/Entry';
import { lendingEnv } from '~/components/Lending';
import { PaybackPanel, RefundPanel, TransferPanel } from '~/components/QuickMoves';
import { Field, Input } from '~/components/Sheet';
import { splitLine, Splitter } from '~/components/Splitter';
import { useToast } from '~/components/Toast';
import { Amount, Body, Card, Label, Loading, Notice, Screen } from '~/components/ui';
import { buildExpense } from '~/lib/expense';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { outbox } from '~/lib/outboxStore';
import { loadPickers } from '~/lib/pickers';
import { useStackAccounts } from '~/lib/stack';
import { supabase } from '~/lib/supabase';
import { useSync } from '~/lib/sync';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

export default function QuickAdd() {
  const c = useTheme();
  const { hide } = useHide();
  const toast = useToast();
  const ask = useConfirm();
  const { data, error, refreshing, reload } = useLoad(() => loadPickers(supabase));
  const { queued, syncing, syncNow, refresh, remove } = useSync();
  const net = useNetworkState();
  const offline = net.isConnected === false || net.isInternetReachable === false;
  const cards = useStackAccounts(data?.accounts ?? []);
  const [type, setType] = useState<TxType>('spend');
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [split, setSplit] = useState<BillDraft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const account = accountId ?? data?.accounts[0]?.id ?? null;
  const accountName = data?.accounts.find((a) => a.id === account)?.name;
  const today = isoDate(todayManila());
  const when = (iso: string) => `${relativeDay(manilaDate(iso), today)} ${timeLabel(iso)}`;
  const centavos = parsePesos(amount.trim()) ?? null;
  const category = data?.categories.find((x) => x.id === categoryId)?.name;

  const clear = () => {
    setAmount('');
    setMerchant('');
    setCategoryId(null);
    setSplit(null);
  };

  const save = useCallback(async () => {
    setProblem(null);
    let paid = amount;
    let rows: SplitRow[] = [];
    let dueOn = '';
    // A split is checked before the expense is saved, so a mistake saves nothing.
    if (split) {
      const total = parsePesos(amount.trim());
      if (total === undefined || total <= 0) return setProblem('Enter the whole bill above zero, like 1,400.');
      const checked = checkDraft(split, total);
      if ('error' in checked) return setProblem(checked.error);
      // Only what left your account is recorded: what others put in at the table never did.
      paid = (checked.paidByYou / 100).toFixed(2);
      rows = checked.rows;
      dueOn = checked.dueOn;
    }
    const id = randomUUID();
    const built = buildExpense({ id, amountText: paid, merchant, accountId: account, categoryId });
    if ('error' in built) return setProblem(built.error);
    setSaving(true);
    try {
      // Always queue first, then send: one path whether or not there is signal, and a retry can never double-save.
      await outbox.add(built.row);
      await syncNow();
      const stillWaiting = (await outbox.all()).some((q) => q.row.id === id);
      await refresh();
      // Splitting needs the expense on the server first; offline, it is saved whole and split later from the Inbox.
      const done = rows.length > 0 && !stillWaiting ? await splitBill(supabase, { txnId: id, rows, dueOn }, lendingEnv()) : null;
      if (done && 'error' in done) setProblem(`Saved, but not split: ${done.error} Split it from the Inbox.`);
      else if (stillWaiting) toast(split ? 'Saved whole on your phone. Once it has synced, split it from the Inbox.' : 'Saved on your phone. It will sync when you are back online.');
      else toast(done ? 'Saved and split. Only your share counts as spending.' : 'Expense saved.');
      setAmount('');
      setMerchant('');
      setCategoryId(null);
      setSplit(null);
    } catch {
      setProblem('Could not save that. Try again.');
    } finally {
      setSaving(false);
    }
  }, [amount, merchant, account, categoryId, split, syncNow, refresh, toast]);

  const discard = async (id: string) => {
    const ok = await ask({ title: 'Delete this expense?', message: 'It was never sent, so it is gone for good.', confirmLabel: 'Delete', cancelLabel: 'Keep', danger: true });
    if (ok) void remove(id);
  };

  const saved = (message: string) => {
    clear();
    toast(message);
  };
  const common = { amount, accounts: cards, offline, onSaved: saved };
  const note = type === 'spend' ? (accountName ? `Dated now · Comes out of ${accountName}` : 'Dated now · Pick an account') : type === 'transfer' ? 'Dated now · Moves between your accounts' : type === 'refund' ? 'Dated now · Money coming back' : 'Dated now · Money paid back to you';

  return (
    <Screen title="Quick add" refreshing={refreshing} onRefresh={reload}>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? <Loading shape="form" /> : null}
      {data?.offline ? <Notice>You are offline. Accounts and categories are from the last time you were online.</Notice> : null}

      {queued.length > 0 ? (
        <Card>
          <Label>{queued.length} waiting to sync</Label>
          {queued.map((q) => (
            <View key={q.row.id} style={s.row}>
              <View style={{ flex: 1 }}>
                <Body>{q.row.merchant ?? 'Expense'}</Body>
                <Text style={{ color: q.lastError ? c.err : c.muted, fontFamily: fonts.body, fontSize: 12 }}>
                  {q.lastError ? `Rejected: ${q.lastError}` : when(q.row.occurred_at)}
                </Text>
              </View>
              <Amount value={money(q.row.amount)} />
              {q.lastError ? (
                <Pressable onPress={() => discard(q.row.id)} accessibilityRole="button" accessibilityLabel="Delete this expense" style={[s.small, { backgroundColor: c.soft }]}>
                  <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>Delete</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
          <Pressable onPress={syncNow} disabled={syncing} accessibilityRole="button" style={[s.btn, { backgroundColor: c.soft, opacity: syncing ? 0.6 : 1 }]}>
            <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{syncing ? 'Syncing…' : 'Sync now'}</Text>
          </Pressable>
        </Card>
      ) : null}

      {data && data.accounts.length === 0 ? <Notice>Add an account first, then you can record spending against it.</Notice> : null}

      {data && data.accounts.length > 0 ? (
        <>
          <AmountBand value={amount} onChangeText={setAmount} note={note} />
          <TypeSwitch value={type} onChange={(v) => { setProblem(null); setType(v); }} />
          {type === 'transfer' ? <TransferPanel {...common} /> : null}
          {type === 'refund' ? <RefundPanel {...common} categories={data.categories} today={today} /> : null}
          {type === 'payback' ? <PaybackPanel {...common} /> : null}
          {type === 'spend' ? (
            <Card style={{ gap: 12 }}>
              <Field label="Where">
                <Input value={merchant} onChangeText={setMerchant} placeholder="Shop or note" maxLength={80} />
              </Field>
              <CardStack label="Paid from" accounts={cards} value={account} onChange={setAccountId} />
              <Dropdown
                label="Category"
                value={categoryId}
                options={[{ value: null, label: 'No category' }, ...data.categories.map((x) => ({ value: x.id, label: x.name }))]}
                onChange={(v) => setCategoryId(v)}
              />

              <SwitchRow label="Split this bill" note="Only your share counts as spending" value={split !== null} onChange={(on) => setSplit(on ? newDraft() : null)} />
              {split ? <Splitter draft={split} onChange={setSplit} total={centavos} today={today} onUseTotal={(t) => setAmount((t / 100).toFixed(2))} /> : null}

              <Text accessibilityLiveRegion="polite" style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>
                {split ? splitLine(split, centavos, hide) : `${peso(money(centavos ?? 0), hide)} to ${category ?? 'no category'}`}
              </Text>
              {problem ? <Text accessibilityRole="alert" style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
              <Pressable onPress={() => void save()} disabled={saving} accessibilityRole="button" style={[s.btn, { backgroundColor: c.accent, opacity: saving ? 0.7 : 1 }]}>
                <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 16 }}>{saving ? 'Saving…' : 'Save expense'}</Text>
              </Pressable>
            </Card>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btn: { minHeight: 52, borderRadius: 999, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  small: { minHeight: 40, borderRadius: 999, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
});
