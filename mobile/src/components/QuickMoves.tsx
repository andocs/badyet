import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { IsoDate } from '@/lib/domain/dates';
import { money, parsePesos } from '@/lib/domain/money';
import { loadLendingContext } from '@/lib/lending/context';
import { paybackEffect, pesoText } from '@/lib/lending/forms';
import { dueChips, outstandingOf } from '@/lib/lending/model';
import { recordPayback } from '@/lib/lending/write';
import { loadRefunds } from '@/lib/refunds/data';
import { needsCategory, NO_PURCHASE, purchaseOptions, refundEffect } from '@/lib/refunds/forms';
import { CardStack, type StackAccount } from '~/components/CardStack';
import { Choices, DateField, Effect, lendingEnv, Muted } from '~/components/Lending';
import { Field, Input } from '~/components/Sheet';
import { Card, Loading, Notice } from '~/components/ui';
import { moveMoney } from '~/lib/accountsWrite';
import { addRefund } from '~/lib/quickRefund';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

/** Quick add's Transfer, Refund and Payback. All three write straight to the server, so they need a connection. */
type Common = {
  /** The amount in the band, as typed. */
  amount: string;
  accounts: StackAccount[];
  offline: boolean;
  /** Clears the form and says what happened. */
  onSaved: (message: string) => void;
};

function useSave(onSaved: (message: string) => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (write: () => Promise<{ ok: true } | { error: string }>, message: string) => {
    setBusy(true);
    setProblem(null);
    try {
      const r = await write();
      if ('error' in r) setProblem(r.error);
      else onSaved(message);
    } catch {
      setProblem('Could not save that. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return { problem, busy, run };
}

function Save({ label, problem, busy, offline, onPress }: { label: string; problem: string | null; busy: boolean; offline: boolean; onPress: () => void }) {
  const c = useTheme();
  const off = busy || offline;
  return (
    <>
      {offline ? <Muted>You are offline. This one needs a connection; only spending can be saved without one.</Muted> : null}
      {problem ? <Text accessibilityRole="alert" style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
      <Pressable onPress={onPress} disabled={off} accessibilityRole="button" accessibilityState={{ disabled: off, busy }} style={[s.btn, { backgroundColor: c.accent, opacity: off ? 0.6 : 1 }]}>
        <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 16 }}>{busy ? 'Saving…' : label}</Text>
      </Pressable>
    </>
  );
}

export function TransferPanel({ amount, accounts, offline, onSaved }: Common) {
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const { problem, busy, run } = useSave(onSaved);
  const source = from ?? accounts[0]?.id ?? '';
  const target = accounts.find((a) => a.id === to && a.id !== source);
  return (
    <Card>
      <CardStack label="From" accounts={accounts} value={source} onChange={setFrom} />
      <CardStack label="To" noneLabel="Pick an account" accounts={accounts.filter((a) => a.id !== source)} value={target?.id ?? null} onChange={(v) => setTo(v || null)} />
      <Field label="Note (optional)">
        <Input value={note} onChangeText={setNote} maxLength={200} />
      </Field>
      <Muted>A transfer is not spending: it moves money, or pays your card.</Muted>
      <Save label="Move money" problem={problem} busy={busy} offline={offline} onPress={() => void run(() => moveMoney(supabase, { from: source, to: target?.id ?? '', amount, note }), `Moved to ${target?.name ?? 'the other account'}.`)} />
    </Card>
  );
}

export function RefundPanel({ amount, accounts, offline, onSaved, categories, today }: Common & { categories: { id: string; name: string }[]; today: IsoDate }) {
  const { data, error } = useLoad(() => loadRefunds(supabase));
  const [into, setInto] = useState<string | null>(null);
  const [bought, setBought] = useState<string>(NO_PURCHASE);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const { problem, busy, run } = useSave(onSaved);
  if (!data) return offline || error ? <Notice>Refunds need a connection.</Notice> : <Loading shape="form" />;
  if (!data.ready) return <Notice>Refunds need the latest database update.</Notice>;

  const accountId = into ?? accounts[0]?.id ?? null;
  const centavos = parsePesos(amount.trim()) ?? 0;
  const back = { accountId: accountId ?? '', amount: centavos, at: new Date().toISOString(), merchant: '' };
  const purchase = data.purchases.find((p) => p.id === bought) ?? null;
  const asks = needsCategory(centavos, purchase);
  const names = new Map(categories.map((x) => [x.id, x.name]));
  return (
    <Card>
      <CardStack label="Back into" accounts={accounts} value={accountId} onChange={setInto} />
      <Choices label="Which purchase is it for?" options={purchaseOptions(back, data, names, today, purchase)} value={purchase?.id ?? NO_PURCHASE} onPick={setBought} />
      {asks ? <Choices label={purchase ? 'Category the purchase counts in' : 'Money goes back to'} options={categories.filter((x) => x.name !== 'Credit card payment').map((x) => ({ key: x.id, label: x.name }))} value={categoryId} onPick={setCategoryId} /> : null}
      <Effect>{refundEffect(centavos, purchase, names.get(purchase?.categoryId ?? categoryId ?? '') ?? null)}</Effect>
      <Save
        label="Save refund"
        problem={problem}
        busy={busy}
        offline={offline}
        onPress={() => void run(() => addRefund(supabase, { id: randomUUID(), accountId, amount, merchant: purchase?.merchant ?? 'Refund', purchaseId: purchase?.id ?? null, categoryId: asks ? categoryId : null }), 'Refund saved.')}
      />
    </Card>
  );
}

export function PaybackPanel({ amount, accounts, offline, onSaved }: Common) {
  const { data, error, reload } = useLoad(() => loadLendingContext(supabase));
  const [loanId, setLoanId] = useState<string | null>(null);
  const [into, setInto] = useState<string | null>(null);
  const [rest, setRest] = useState<string | null>(null);
  const { problem, busy, run } = useSave((message) => {
    void reload();
    onSaved(message);
  });
  if (!data) return offline || error ? <Notice>Paybacks need a connection.</Notice> : <Loading shape="form" />;
  const loan = data.openLoans.find((l) => l.id === loanId) ?? data.openLoans[0];
  if (!data.ready || !loan) return <Notice>{data.ready ? 'Nobody owes you anything right now.' : 'Lending needs the latest database update.'}</Notice>;

  const accountId = into ?? accounts[0]?.id ?? '';
  const owed = outstandingOf(loan);
  const paid = parsePesos(amount.trim()) ?? null;
  const left = paid !== null && paid > 0 && paid < owed ? money(owed - paid) : null;
  const due = rest ?? dueChips(data.lend.today, data.lend.paydays).find((d) => d.date > data.lend.today)!.date;
  return (
    <Card>
      <CardStack label="Into" noneLabel="Cash that no account tracks" accounts={accounts} value={accountId} onChange={setInto} />
      <Choices label="Whose payback?" options={data.openLoans.map((l) => ({ key: l.id, label: `${l.borrower} · ${pesoText(outstandingOf(l))} owed` }))} value={loan.id} onPick={setLoanId} />
      {left !== null ? <DateField label={`When will the other ${pesoText(left)} come?`} value={due} onChange={setRest} ctx={data.lend} /> : null}
      {paid !== null && paid > 0 ? (
        <View>
          <Effect>{paid > owed ? `This is more than ${loan.borrower} still owes (${pesoText(owed)}).` : paybackEffect(loan.from, paid, owed, loan.borrower, left !== null && /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null)}</Effect>
        </View>
      ) : null}
      <Save
        label="Save payback"
        problem={problem}
        busy={busy}
        offline={offline}
        onPress={() => void run(() => recordPayback(supabase, { loanId: loan.id, manual: { amount, accountId: accountId || null }, nextDue: left !== null ? due : null }, lendingEnv()), `Payback from ${loan.borrower} saved.`)}
      />
    </Card>
  );
}

const s = StyleSheet.create({
  btn: { minHeight: 52, borderRadius: 999, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
});
