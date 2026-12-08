import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { editTransaction, manilaFields } from '@/lib/inbox/edit';
import { parsePesos } from '@/lib/domain/money';
import { editLending, loanOfTxn, pesoText, withSource, type Filed } from '@/lib/lending/forms';
import { dueChips, outstandingOf } from '@/lib/lending/model';
import { sourceKey } from '@/lib/lending/sources';
import type { IsoDate } from '@/lib/domain/dates';
import { AUTO_NOTE, isRefundRow, needsCategory, NO_PURCHASE, purchaseOptions, refundEffect, refundFor } from '@/lib/refunds/forms';
import { likelyRefund } from '@/lib/refunds/match';
import { undoRefund } from '@/lib/refunds/write';
import { splitTransfer } from '@/lib/inbox/split-transfer';
import { Choices, DateField, LendFields, lendingEnv, Muted, newDraft, type LendDraft } from '~/components/Lending';
import { DateInput } from '~/components/DateInput';
import { SplitFields } from '~/components/SplitFields';
import { sharesOf, splitBill, splitDue, type SplitRow } from '@/lib/lending/split';
import { Chip } from '~/components/ui';
import { Field, Input, Sheet, SheetActions } from '~/components/Sheet';
import type { InboxData, InboxTxn } from '~/lib/inbox';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

/**
 * Change an Inbox item: its name, amount, direction, account, date and time, note and how it is filed. A move between your accounts keeps
 * its two accounts. A loan or payback keeps its loan in step.
 */
export function InboxEditSheet({ otherSide = null, t, accounts, categories, lending, refunds, today, onClose, onSaved }: { /** The other half, when this is a transfer the app put together from messages. */ otherSide?: InboxTxn | null; t: InboxTxn; accounts: { id: string; name: string }[]; categories: { id: string; name: string }[]; lending: InboxData['lending']; refunds: InboxData['refunds']; today: IsoDate; onClose: () => void; onSaved: () => void }) {
  const c = useTheme();
  const when = manilaFields(t.occurredAt);
  const [merchant, setMerchant] = useState(t.who === 'Expense' || /^Transfer (in|out)$/.test(t.who) ? '' : t.who);
  const [amount, setAmount] = useState((Math.abs(t.amount) / 100).toFixed(2));
  const [direction, setDirection] = useState<'in' | 'out'>(t.amount < 0 ? 'out' : 'in');
  const [accountId, setAccountId] = useState(t.accountId);
  const [categoryId, setCategoryId] = useState<string | null>(t.categoryId ?? null);
  const [date, setDate] = useState(when.date);
  const [time, setTime] = useState(when.time);
  const [note, setNote] = useState(t.note ?? '');
  const [otherOwner, setOtherOwner] = useState(t.otherOwner ?? '');
  const paired = !!t.peerAccount;
  const link = lending && !paired ? loanOfTxn(lending.loans, t.id) : null;
  const wasRefund = isRefundRow(t);
  const [filed, setFiled] = useState<Filed>(link ? (link.role === 'lent' ? 'loan' : 'payback') : wasRefund ? 'refund' : 'normal');
  const [boughtId, setBoughtId] = useState<string | null>(refunds.links[t.id]?.purchaseId ?? null);
  const [draft, setDraft] = useState<LendDraft | null>(() => (link?.role === 'lent' ? { borrower: link.loan.borrower, dueOn: link.loan.dueOn, fromKey: sourceKey(link.loan.from) } : null));
  const [loanId, setLoanId] = useState(link?.role === 'payback' ? link.loan.id : '');
  const [restDue, setRestDue] = useState<string | null>(null);
  // A transfer taken out of its loan becomes ordinary money again, so it gets a direction and a category.
  const isTransfer = t.kind === 'transfer' && !(link && filed === 'normal');
  const shownDirection = filed === 'loan' ? 'out' : filed === 'payback' || filed === 'refund' ? 'in' : isTransfer ? (t.amount < 0 ? 'out' : 'in') : direction;
  // Money out with no other account of yours on the far side may have gone to someone else.
  const askOwner = !paired && shownDirection === 'out' && filed !== 'loan';

  // The loans a payback can be for: those still owed, and the one it already belongs to.
  const payable = lending ? [...(link?.role === 'payback' && !lending.openLoans.some((l) => l.id === link.loan.id) ? [link.loan] : []), ...lending.openLoans] : [];
  const chosen = payable.find((l) => l.id === loanId) ?? payable[0] ?? null;
  const sameLoan = link?.role === 'payback' && chosen?.id === link.loan.id;
  const centavos = parsePesos(amount.trim()) ?? null;
  const owed = chosen ? outstandingOf(chosen) : 0;
  const rest = filed === 'payback' && !sameLoan && centavos !== null && centavos < owed ? owed - centavos : 0;
  const nextDue = restDue ?? (lending ? dueChips(lending.lend.today, lending.lend.paydays).find((d) => d.date > lending.lend.today)!.date : '');
  const loanDraft = lending ? (draft ?? newDraft(lending.lend)) : null;
  const choices: { key: Filed; label: string }[] = shownDirection === 'out'
    ? [{ key: 'normal', label: 'Spending' }, ...(lending ? [{ key: 'loan' as const, label: 'Lending' }] : [])]
    : [{ key: 'normal', label: 'Income' }, ...(refunds.ready ? [{ key: 'refund' as const, label: 'Refund' }] : []), ...(payable.length > 0 ? [{ key: 'payback' as const, label: 'Loan payback' }] : [])];

  const back = { accountId, amount: centavos ?? Math.abs(t.amount), at: t.occurredAt, merchant };
  const purchase = refunds.purchases.find((p) => p.id === (boughtId ?? likelyRefund(back, refunds.purchases)?.id ?? NO_PURCHASE)) ?? null;
  const categoryNames = new Map(categories.map((k) => [k.id, k.name]));
  const refundAsks = filed === 'refund' && needsCategory(back.amount, purchase);
  const filedFor = wasRefund && t.status === 'confirmed' ? refundFor(t.id, refunds, today) : null;
  const notARefund = async () => {
    setBusy(true);
    setProblem(null);
    const r = await undoRefund(supabase, t.id);
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved();
  };
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const split = () =>
    Alert.alert('Split into two transactions?', 'Use this when these are not one move between your accounts. They go back to To check, and count in your balances again once you confirm them.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Split',
        onPress: async () => {
          setBusy(true);
          setProblem(null);
          const r = await splitTransfer(supabase, t.id);
          setBusy(false);
          if ('error' in r) return setProblem(r.error);
          if (r.removed) Alert.alert('Split', 'The side the app had added itself is removed. The other is in To check.');
          onSaved();
        },
      },
    ]);

  const canSplit = !!lending && !paired && !link && !isTransfer && filed === 'normal' && shownDirection === 'out';
  const [splitRows, setSplitRows] = useState<SplitRow[] | null>(null);
  const [splitDueOn, setSplitDueOn] = useState<string>(() => splitDue(today));
  const splitting = canSplit ? splitRows : null;

  const save = async () => {
    // Checked before anything is saved, so a mistake in the split changes nothing.
    const shares = splitting ? sharesOf(centavos ?? 0, splitting) : null;
    if (shares && 'error' in shares) return setProblem(shares.error);
    setBusy(true);
    setProblem(null);
    const about = lending && !paired ? editLending(filed, link !== null, loanDraft!, { loanId: chosen?.id ?? '', nextDue: rest > 0 ? nextDue : null }) : undefined;
    const r = await editTransaction(supabase, { id: t.id, merchant, amount, direction: shownDirection, accountId, categoryId: filed === 'refund' ? (purchase?.categoryId ?? categoryId) : isTransfer || filed !== 'normal' ? undefined : categoryId, date, time, note, ...(filed === 'refund' ? { refund: { as: 'refund' as const, purchaseId: purchase?.id ?? null } } : wasRefund ? { refund: { as: 'none' as const } } : {}), ...(askOwner && otherOwner.trim() !== (t.otherOwner ?? '') ? { otherOwner } : {}), ...(about ? { lending: about } : {}) }, lendingEnv());
    const done = !('error' in r) && splitting ? await splitBill(supabase, { txnId: t.id, rows: splitting, dueOn: splitDueOn }, lendingEnv()) : r;
    setBusy(false);
    if ('error' in done) setProblem(done.error);
    else onSaved();
  };

  return (
    <Sheet title="Edit item" onClose={onClose}>
      <Field label="Name">
        <Input value={merchant} onChangeText={setMerchant} maxLength={80} placeholder="Who it was with" />
      </Field>
      <Field label="Amount (₱)">
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      </Field>
      {isTransfer || filed !== 'normal' ? null : (
        <Field label="Money">
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip label="Went out" on={direction === 'out'} onPress={() => setDirection('out')} />
            <Chip label="Came in" on={direction === 'in'} onPress={() => setDirection('in')} />
          </View>
        </Field>
      )}
      {paired ? (
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>A move between your accounts keeps both sides, so the amount, time and note change on both.</Text>
      ) : (
        <Field label="Account">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {accounts.map((a) => (
              <Chip key={a.id} label={a.name} on={accountId === a.id} onPress={() => setAccountId(a.id)} />
            ))}
          </View>
        </Field>
      )}
      {otherSide ? (
        <View style={{ gap: 6 }}>
          {[t, otherSide].sort((a, b) => a.amount - b.amount).map((side) => (
            <Muted key={side.id}>{side.amount < 0 ? 'Money out' : 'Money in'}: {side.account} · {side.who}</Muted>
          ))}
          <Muted>Both sides are shown as one transfer. If they are really two different transactions, split them.</Muted>
          <View style={{ flexDirection: 'row' }}>
            <Chip label="Split into two transactions" on={false} onPress={() => (busy ? undefined : split())} />
          </View>
        </View>
      ) : null}
      {filedFor ? (
        <View style={{ gap: 6 }}>
          <Muted>{filedFor.text}</Muted>
          {filedFor.auto ? <Muted>{AUTO_NOTE}</Muted> : null}
          <View style={{ flexDirection: 'row' }}>
            <Chip label="Not a refund" on={false} onPress={() => (busy ? undefined : void notARefund())} />
          </View>
        </View>
      ) : null}
      {!paired && choices.length > 1 ? <Choices label="Filed as" options={choices} value={filed} onPick={(k) => setFiled(k as Filed)} /> : null}
      {filed === 'refund' ? (
        <>
          <Choices label="Which purchase is it for?" options={purchaseOptions(back, refunds, categoryNames, today, purchase)} value={purchase?.id ?? NO_PURCHASE} onPick={setBoughtId} />
          {refundAsks ? <Choices label={purchase ? 'Category the purchase counts in' : 'Money goes back to'} options={categories.filter((k) => k.name !== 'Credit card payment').map((k) => ({ key: k.id, label: k.name }))} value={categoryId} onPick={setCategoryId} /> : null}
          <Muted>{refundEffect(back.amount, purchase, categoryNames.get(purchase?.categoryId ?? categoryId ?? '') ?? null)}</Muted>
        </>
      ) : null}
      {link ? (
        <Muted>
          {filed === 'normal'
            ? link.role === 'lent'
              ? 'Saving removes this loan. One that has paybacks has to be removed on the Lending page.'
              : 'Saving removes this payback, so the money is owed again.'
            : 'This is part of a loan: a new amount or date changes the loan too. The rest is under More, then Lending.'}
        </Muted>
      ) : null}
      {lending && filed === 'loan' ? (
        <LendFields ctx={link?.role === 'lent' ? { ...lending.lend, sources: withSource(lending.lend.sources, link.loan.from) } : lending.lend} draft={loanDraft!} onChange={setDraft} amount={centavos} minDue={date} />
      ) : null}
      {lending && filed === 'payback' && chosen ? (
        <>
          <Choices label="Whose payback?" options={payable.map((l) => ({ key: l.id, label: outstandingOf(l) > 0 ? `${l.borrower} · ${pesoText(outstandingOf(l))} still owed` : `${l.borrower} · paid` }))} value={chosen.id} onPick={setLoanId} />
          {rest > 0 ? <DateField label={`When will the other ${pesoText(rest)} come?`} value={nextDue} onChange={setRestDue} ctx={lending.lend} /> : null}
        </>
      ) : null}
      {isTransfer || filed !== 'normal' ? null : (
        <Field label="Category">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip label="None" on={categoryId === null} onPress={() => setCategoryId(null)} />
            {categories.map((k) => (
              <Chip key={k.id} label={k.name} on={categoryId === k.id} onPress={() => setCategoryId(k.id)} />
            ))}
          </View>
        </Field>
      )}
      {canSplit ? (
        <>
          <View style={{ flexDirection: 'row' }}>
            <Chip label={splitting ? "Don't split" : 'Split this bill'} on={splitting !== null} onPress={() => setSplitRows(splitRows ? null : [{ name: '', amount: '' }])} />
          </View>
          {splitting ? <SplitFields total={centavos} rows={splitting} onRows={setSplitRows} dueOn={splitDueOn} onDueOn={setSplitDueOn} today={today} /> : null}
        </>
      ) : null}
      {askOwner ? (
        <Field label="Others: whose account did it go to? (optional)">
          <Input value={otherOwner} onChangeText={setOtherOwner} maxLength={80} placeholder="Only for someone else's account" />
        </Field>
      ) : null}
      <Field label="Date">
        <DateInput label="Date" value={date} onChange={setDate} />
      </Field>
      <Field label="Time (24-hour, Philippine time)">
        <Input value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" placeholder="10:02" />
      </Field>
      <Field label="Note">
        <Input value={note} onChangeText={setNote} maxLength={200} placeholder="Add a note (optional)" />
      </Field>
      <SheetActions onClose={onClose} onSave={() => void save()} busy={busy} saveLabel="Save changes" problem={problem} />
    </Sheet>
  );
}
