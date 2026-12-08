import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { addOtherSide, checkOtherAccount } from '@/lib/capture/other-side';
import { ensureTransferCategory } from '@/lib/capture/transfer-category';
import type { IsoDate } from '@/lib/domain/dates';
import { money, parsePesos } from '@/lib/domain/money';
import { editTransaction, manilaFields } from '@/lib/inbox/edit';
import { splitTransfer } from '@/lib/inbox/split-transfer';
import { editLending, loanOfTxn, pesoText, withSource, type Filed } from '@/lib/lending/forms';
import { dueChips, outstandingOf } from '@/lib/lending/model';
import { sourceKey } from '@/lib/lending/sources';
import { splitBill, type SplitRow } from '@/lib/lending/split';
import { AUTO_NOTE, isRefundRow, needsCategory, NO_PURCHASE, purchaseOptions, refundEffect, refundFor } from '@/lib/refunds/forms';
import { likelyRefund } from '@/lib/refunds/match';
import { undoRefund } from '@/lib/refunds/write';
import { checkDraft, newDraft as newBill, type BillDraft } from '@/lib/split/draft';
import { CardStack } from '~/components/CardStack';
import { DateInput } from '~/components/DateInput';
import { AmountBand, SwitchRow, TypeSwitch, type TxType } from '~/components/Entry';
import { Choices, DateField, LendFields, lendingEnv, Muted, newDraft, type LendDraft } from '~/components/Lending';
import { Field, Input, Sheet, SheetActions } from '~/components/Sheet';
import { splitLine, Splitter } from '~/components/Splitter';
import { Chip } from '~/components/ui';
import { useHide } from '~/lib/hide';
import type { InboxData, InboxTxn } from '~/lib/inbox';
import { peso } from '~/lib/money';
import { useStackAccounts } from '~/lib/stack';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

/**
 * Change an Inbox item: its name, amount, direction, account, date and time, note and how it is filed. A move between your accounts keeps
 * its two accounts. A loan or payback keeps its loan in step.
 */
export function InboxEditSheet({ otherSide = null, t, accounts, categories, lending, refunds, today, onClose, onSaved }: { /** The other half, when this is a transfer the app put together from messages. */ otherSide?: InboxTxn | null; t: InboxTxn; accounts: { id: string; name: string }[]; categories: { id: string; name: string }[]; lending: InboxData['lending']; refunds: InboxData['refunds']; today: IsoDate; onClose: () => void; /** Gets the words for the toast. */ onSaved: (message: string) => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const cards = useStackAccounts(accounts);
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
  const [asMove, setAsMove] = useState(false);
  const [otherId, setOtherId] = useState('');
  const [boughtId, setBoughtId] = useState<string | null>(refunds.links[t.id]?.purchaseId ?? null);
  const [draft, setDraft] = useState<LendDraft | null>(() => (link?.role === 'lent' ? { borrower: link.loan.borrower, dueOn: link.loan.dueOn, fromKey: sourceKey(link.loan.from) } : null));
  const [loanId, setLoanId] = useState(link?.role === 'payback' ? link.loan.id : '');
  const [restDue, setRestDue] = useState<string | null>(null);
  const [bill, setBill] = useState<BillDraft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A move that is not part of a loan stays a move: only its details and its other side can change.
  const isTransfer = t.kind === 'transfer' && !link;
  const type: TxType = isTransfer || asMove ? 'transfer' : filed === 'refund' ? 'refund' : filed === 'payback' ? 'payback' : 'spend';
  const shownDirection = filed === 'loan' ? 'out' : isTransfer ? (t.amount < 0 ? 'out' : 'in') : direction;
  // Money out with no other account of yours on the far side may have gone to someone else.
  const askOwner = !paired && shownDirection === 'out' && filed !== 'loan';
  const pickType = (next: TxType) => {
    setProblem(null);
    setAsMove(next === 'transfer');
    setFiled(next === 'refund' ? 'refund' : next === 'payback' ? 'payback' : next === 'spend' && link?.role === 'lent' ? 'loan' : 'normal');
  };

  // The loans a payback can be for: those still owed, and the one it already belongs to.
  const payable = lending ? [...(link?.role === 'payback' && !lending.openLoans.some((l) => l.id === link.loan.id) ? [link.loan] : []), ...lending.openLoans] : [];
  const chosen = payable.find((l) => l.id === loanId) ?? payable[0] ?? null;
  const sameLoan = link?.role === 'payback' && chosen?.id === link.loan.id;
  const centavos = parsePesos(amount.trim()) ?? null;
  const owed = chosen ? outstandingOf(chosen) : 0;
  const rest = filed === 'payback' && !sameLoan && centavos !== null && centavos < owed ? owed - centavos : 0;
  const nextDue = restDue ?? (lending ? dueChips(lending.lend.today, lending.lend.paydays).find((d) => d.date > lending.lend.today)!.date : '');
  const loanDraft = lending ? (draft ?? newDraft(lending.lend)) : null;

  const back = { accountId, amount: centavos ?? Math.abs(t.amount), at: t.occurredAt, merchant };
  const purchase = refunds.purchases.find((p) => p.id === (boughtId ?? likelyRefund(back, refunds.purchases)?.id ?? NO_PURCHASE)) ?? null;
  const categoryNames = new Map(categories.map((k) => [k.id, k.name]));
  const refundAsks = filed === 'refund' && needsCategory(back.amount, purchase);
  const filedFor = wasRefund && t.status === 'confirmed' ? refundFor(t.id, refunds, today) : null;

  // Why the picked type cannot be saved as things are.
  const blocked =
    (type === 'refund' || type === 'payback') && shownDirection !== 'in'
      ? `Only money that came in can be a ${type}. Set Money to Came in first.`
      : type === 'refund' && !refunds.ready
        ? 'Refunds need the latest database update.'
        : type === 'payback' && !chosen
          ? 'Nobody owes you anything right now.'
          : null;

  const notARefund = () =>
    Alert.alert('Not a refund?', 'It goes back to To check as money in, and the purchase counts in full again.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Not a refund',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          setProblem(null);
          const r = await undoRefund(supabase, t.id);
          setBusy(false);
          if ('error' in r) setProblem(r.error);
          else onSaved('Not a refund any more. It is in To check.');
        },
      },
    ]);

  const splitPair = () =>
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
          onSaved(r.removed ? 'Split. The side the app had added itself is removed; the other is in To check.' : 'Split into two transactions.');
        },
      },
    ]);

  const canSplit = !!lending && !paired && !link && type === 'spend' && filed === 'normal' && shownDirection === 'out';
  const splitting = canSplit ? bill : null;
  // A one-sided move can get its other side.
  const canAddSide = !paired && type === 'transfer';
  const otherAccount = canAddSide && otherId !== accountId ? otherId : '';

  const save = async () => {
    if (blocked) return setProblem(blocked);
    let paid = amount;
    let rows: SplitRow[] = [];
    let dueOn = '';
    // Checked before anything is saved, so a mistake in the split changes nothing.
    if (splitting) {
      const checked = checkDraft(splitting, centavos ?? 0);
      if ('error' in checked) return setProblem(checked.error);
      paid = (checked.paidByYou / 100).toFixed(2);
      rows = checked.rows;
      dueOn = checked.dueOn;
    }
    setBusy(true);
    setProblem(null);
    const fail = (message: string) => {
      setBusy(false);
      setProblem(message);
    };
    let moveCategory: string | null = null;
    if (asMove) {
      moveCategory = await ensureTransferCategory(supabase).catch(() => null);
      if (!moveCategory) return fail('Could not change that. Try again.');
    }
    if (otherAccount) {
      const ok = await checkOtherAccount(supabase, accountId, otherAccount);
      if ('error' in ok) return fail(ok.error);
    }
    const about = lending && !paired ? editLending(filed, link !== null, loanDraft!, { loanId: chosen?.id ?? '', nextDue: rest > 0 ? nextDue : null }) : undefined;
    const category = filed === 'refund' ? (purchase?.categoryId ?? categoryId) : asMove ? moveCategory : isTransfer || filed !== 'normal' ? undefined : categoryId;
    const r = await editTransaction(supabase, { id: t.id, merchant, amount: paid, direction: shownDirection, accountId, categoryId: category, date, time, note, ...(filed === 'refund' ? { refund: { as: 'refund' as const, purchaseId: purchase?.id ?? null } } : wasRefund ? { refund: { as: 'none' as const } } : {}), ...(askOwner && otherOwner.trim() !== (t.otherOwner ?? '') ? { otherOwner } : {}), ...(about ? { lending: about } : {}) }, lendingEnv());
    if ('error' in r) return fail(r.error);
    if (otherAccount) {
      const side = await addOtherSide(supabase, { id: t.id, otherAccountId: otherAccount, newId: Crypto.randomUUID() });
      if ('error' in side) return fail(side.error);
    }
    if (rows.length > 0) {
      const done = await splitBill(supabase, { txnId: t.id, rows, dueOn }, lendingEnv());
      if ('error' in done) return fail(done.error);
    }
    setBusy(false);
    onSaved(rows.length > 0 ? 'Saved and split.' : 'Changes saved.');
  };

  const total = peso(money(centavos ?? 0), hide);
  const line = splitting
    ? splitLine(splitting, centavos, hide)
    : type === 'transfer'
      ? 'A transfer: not counted as spending'
      : type === 'refund'
        ? `${total} comes back`
        : type === 'payback'
          ? `${total} paid back to you`
          : filed === 'loan'
            ? `${total} lent`
            : `${total} to ${categoryNames.get(categoryId ?? '') ?? 'no category'}`;

  return (
    <Sheet title="Edit item" onClose={onClose}>
      <AmountBand value={amount} onChangeText={setAmount} note={t.status === 'pending' ? 'Pending' : 'Confirmed'} />
      {!paired && !isTransfer ? <TypeSwitch value={type} onChange={pickType} /> : null}
      <Field label="Name (who it was with)">
        <Input value={merchant} onChangeText={setMerchant} maxLength={80} placeholder="Who it was with" />
      </Field>
      {isTransfer || filed === 'loan' ? null : (
        <Field label="Money">
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip label="Went out" on={direction === 'out'} onPress={() => setDirection('out')} />
            <Chip label="Came in" on={direction === 'in'} onPress={() => setDirection('in')} />
          </View>
        </Field>
      )}
      {paired ? (
        <Muted>A move between your accounts keeps both sides, so the amount, time and note change on both.</Muted>
      ) : (
        <CardStack label="Account" accounts={cards} value={accountId} onChange={setAccountId} />
      )}
      {canAddSide ? <CardStack label="Other account" noneLabel="Only this side" accounts={cards.filter((a) => a.id !== accountId)} value={otherAccount} onChange={setOtherId} /> : null}
      {otherSide ? (
        <View style={{ gap: 6 }}>
          {[t, otherSide].sort((a, b) => a.amount - b.amount).map((side) => (
            <Muted key={side.id}>{side.amount < 0 ? 'Money out' : 'Money in'}: {side.account} · {side.who}</Muted>
          ))}
          <Muted>Both sides are shown as one transfer. If they are really two different transactions, split them.</Muted>
          <View style={{ flexDirection: 'row' }}>
            <Chip label="Split into two transactions" on={false} onPress={() => (busy ? undefined : splitPair())} />
          </View>
        </View>
      ) : null}
      {filedFor ? (
        <View style={{ gap: 6 }}>
          <Muted>{filedFor.text}</Muted>
          {filedFor.auto ? <Muted>{AUTO_NOTE}</Muted> : null}
          <View style={{ flexDirection: 'row' }}>
            <Chip label="Not a refund" on={false} onPress={() => (busy ? undefined : notARefund())} />
          </View>
        </View>
      ) : null}
      {blocked ? <Muted>{blocked}</Muted> : null}
      {type === 'spend' && lending && !paired && shownDirection === 'out' ? (
        <Choices label="Filed as" options={[{ key: 'normal', label: 'Spending' }, { key: 'loan', label: 'Lending' }]} value={filed} onPick={(k) => setFiled(k as Filed)} />
      ) : null}
      {type === 'refund' && !blocked ? (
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
      {lending && type === 'payback' && !blocked && chosen ? (
        <>
          <Choices label="Whose payback?" options={payable.map((l) => ({ key: l.id, label: outstandingOf(l) > 0 ? `${l.borrower} · ${pesoText(outstandingOf(l))} still owed` : `${l.borrower} · paid` }))} value={chosen.id} onPick={setLoanId} />
          {rest > 0 ? <DateField label={`When will the other ${pesoText(rest)} come?`} value={nextDue} onChange={setRestDue} ctx={lending.lend} /> : null}
        </>
      ) : null}
      {type === 'spend' && filed === 'normal' ? (
        <Field label="Category">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip label="No category" on={categoryId === null} onPress={() => setCategoryId(null)} />
            {categories.map((k) => (
              <Chip key={k.id} label={k.name} on={categoryId === k.id} onPress={() => setCategoryId(k.id)} />
            ))}
          </View>
        </Field>
      ) : null}
      {canSplit ? (
        <>
          <SwitchRow label="Split this bill" note="Only your share counts as spending" value={splitting !== null} onChange={(on) => setBill(on ? newBill() : null)} />
          {splitting ? <Splitter draft={splitting} onChange={setBill} total={centavos} today={today} onUseTotal={(v) => setAmount((v / 100).toFixed(2))} /> : null}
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
      <Text accessibilityLiveRegion="polite" style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>{line}</Text>
      <SheetActions onClose={onClose} onSave={() => void save()} busy={busy} saveLabel="Save changes" problem={problem} />
    </Sheet>
  );
}
