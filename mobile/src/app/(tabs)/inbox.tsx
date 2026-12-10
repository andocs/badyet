import * as Crypto from 'expo-crypto';
import { Pager } from '~/components/Pager';
import { canSplit, mergeTransfers } from '@/lib/inbox/transfer-rows';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppSwitch } from '~/components/AppSwitch';
import { PressScale } from '~/components/PressScale';
import { DEFAULT_CUTOFFS, isoDate, type CutoffSettings } from '@/lib/domain/dates';
import { cutoffSettingsFromPaydays } from '@/lib/engine/months';
import { applyHolidayChanges } from '@/lib/holidays/store';
import { money } from '@/lib/domain/money';
import { relativeDay, timeLabel } from '@/lib/now/format';
import { isRefundRow, needsCategory, NO_PURCHASE, purchaseOptions, refundEffect, refundLabel } from '@/lib/refunds/forms';
import { likelyRefund, type RefundItem } from '@/lib/refunds/match';
import { confirmRefund } from '@/lib/refunds/write';
import { paybackEffect, pesoText } from '@/lib/lending/forms';
import { dueChips, outstandingOf } from '@/lib/lending/model';
import { NO_SOURCE, sourceOfKey } from '@/lib/lending/sources';
import { confirmOthers, createLoan, recordPayback, type OtherWhat, type Result } from '@/lib/lending/write';
import { Choices, DateField, Effect, LendFields, lendingEnv, Muted, newDraft, SourcePicker, type LendDraft } from '~/components/Lending';
import { Field, Input } from '~/components/Sheet';
import { manilaDate } from '@/lib/now/summary';
import { todayManila } from '@/lib/plans/validate';
import { LinearGradient } from 'expo-linear-gradient';
import { useConfirm } from '~/components/Confirm';
import { DetailSheet, Avatar } from '~/components/DetailSheet';
import { Dropdown } from '~/components/Dropdown';
import { HeldCard, useHeldAccounts } from '~/components/HeldCards';
import { InboxEditSheet } from '~/components/InboxEditSheet';
import { FilterSheet, dateRange, isFiltered, NO_FILTER, type Filter } from '~/components/InboxFilter';
import { CardStack, type StackAccount } from '~/components/CardStack';
import type { TxType } from '~/components/Entry';
import { SlideSwitch } from '~/components/SlideSwitch';
import { useToast } from '~/components/Toast';
import { Amount, Body, Card, Loading, Notice, Screen } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { useStackAccounts } from '~/lib/stack';
import { useHeldItems } from '~/lib/CaptureRunner';
import { confirmTransaction, ignoreTransaction, loadInbox, type Category, type InboxData, type InboxTxn } from '~/lib/inbox';
import { supabase } from '~/lib/supabase';
import { useSync } from '~/lib/sync';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

const PAGE = 10;

const when =(iso: string, today: ReturnType<typeof isoDate>) => `${relativeDay(manilaDate(iso), today)} ${timeLabel(iso)}`;

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[s.chip, { backgroundColor: on ? c.accent : c.soft }]}
    >
      <Text
        style={{
          color: on ? c.onAccent : c.ink,
          fontFamily: fonts.bodyBold,
          fontSize: 14,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** An item waiting to be checked, opened as a details sheet: what came in or out, then how to file it. */
function ItemSheet({
  t,
  onClose,
  paired = null,
  categories,
  bills,
  today,
  onConfirm,
  onIgnore,
  onEdit,
  accounts,
  lending,
  refunds,
  onFile,
  pending,
}: {
  /** What is being saved for this row right now. */
  pending: 'confirm' | 'ignore' | null;
  onClose: () => void;
  /** The other side, when both sides of a transfer are here. */
  paired?: InboxTxn | null;
  refunds: InboxData['refunds'];
  lending: InboxData['lending'];
  /** Files the item as lending, a payback or a transfer to someone else. */
  onFile: (t: InboxTxn, run: () => Promise<Result>) => void;
  accounts: StackAccount[];
  t: InboxTxn;
  categories: Category[];
  bills: { id: string; name: string }[];
  today: ReturnType<typeof isoDate>;
  onConfirm: (t: InboxTxn, categoryId: string | null, rule: boolean, note: string, billId: string | null, asTransfer: boolean, otherAccountId: string | null) => void;
  onIgnore: (t: InboxTxn) => void;
  onEdit: (t: InboxTxn) => void;
}) {
  const c = useTheme();
  const { hide } = useHide();
  // With Transfer picked: the account on the other side, when only this side sent a message.
  // A capture rule that sends money to someone else has already picked Transfer and Others.
  const presetOthers = t.amount < 0 && !!t.otherOwner && t.peerAccount === null;
  const [otherId, setOtherId] = useState<string | null>(presetOthers ? 'others' : null);
  const [categoryId, setCategoryId] = useState<string | null>(t.categoryId);
  const [rule, setRule] = useState(t.guess === 'rule');
  const [note, setNote] = useState(t.note ?? '');
  const [billId, setBillId] = useState<string | null>(null);
  const isTransfer = t.kind === 'transfer';
  // The type is its own switch, never a category: spending (or income), a move, a refund or a payback.
  const [pickedType, setPickedType] = useState<TxType | null>(presetOthers ? 'transfer' : null);
  // Money out filed as spending can be lending instead.
  const [lent, setLent] = useState(false);
  const [draft, setDraft] = useState<LendDraft | null>(null);
  const [loanId, setLoanId] = useState<string | null>(null);
  const [rest, setRest] = useState<string | null>(null);
  const [owner, setOwner] = useState(t.otherOwner ?? '');
  const [what, setWhat] = useState<OtherWhat | null>(null);
  const openLoans = lending?.openLoans ?? [];
  // Refunds: money in can give back a purchase, one still waiting here included. It opens as one when a rule said so, or the same
  // shop charged this account for at least this much.
  const back: RefundItem = { accountId: t.accountId, amount: t.amount, at: t.occurredAt, merchant: t.who };
  const canRefund = refunds.ready && t.amount > 0 && !isTransfer;
  const [bought, setBought] = useState<string | null>(null);
  const likely = canRefund ? likelyRefund(back, refunds.purchases) : null;
  const type: TxType = pickedType ?? (canRefund && (isRefundRow(t) || likely !== null) ? 'refund' : 'spend');
  const asT = !isTransfer && type === 'transfer';
  const lend = lending && !isTransfer && type === 'spend' && lent && t.amount < 0 ? lending.lend : null;
  const loan = !isTransfer && type === 'payback' && t.amount > 0
    ? (openLoans.find((l) => l.id === loanId) ?? openLoans.find((l) => outstandingOf(l) === t.amount) ?? openLoans.find((l) => outstandingOf(l) >= t.amount) ?? openLoans[0] ?? null)
    : null;
  const toOthers = lending && asT && t.amount < 0 && otherId === 'others' ? lending.lend : null;
  const lendDraft = lending ? (draft ?? newDraft(lending.lend)) : null;
  const restDue = rest ?? (lending ? dueChips(lending.lend.today, lending.lend.paydays).find((d) => d.date > lending.lend.today)!.date : '');
  const refunding = canRefund && type === 'refund';
  const purchase = refunding ? (refunds.purchases.find((p) => p.id === (bought ?? likely?.id ?? NO_PURCHASE)) ?? null) : null;
  const asksCategory = refunding && needsCategory(t.amount, purchase);
  const categoryNames = new Map(categories.map((x) => [x.id, x.name]));
  // A type this item cannot be: say why, and keep Confirm off.
  const wrong = isTransfer
    ? null
    : type === 'refund' && !canRefund
      ? (t.amount < 0 ? 'Only money that came in can be a refund.' : 'Refunds need the latest database update.')
      : type === 'payback' && !loan
        ? (t.amount < 0 ? 'Only money that came in can be a payback.' : 'Nobody owes you anything right now.')
        : null;
  const spending = !isTransfer && type === 'spend' && !lend;
  const special = lend !== null || loan !== null || toOthers !== null || refunding || wrong !== null;
  const chosen = categories.find((x) => x.id === categoryId)?.name;
  // A transfer-looking item waits a few minutes for its other side; meanwhile it can only be filed as a Transfer.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!t.holdUntil) return;
    const timer = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [t.holdUntil]);
  const holding = t.holdUntil !== null && Date.parse(t.holdUntil) > nowMs;
  const canConfirm = wrong
    ? false
    : refunding
    ? !asksCategory || categoryId !== null
    : lend
    ? lendDraft!.borrower.trim() !== '' && lendDraft!.dueOn !== ''
    : loan
      ? t.amount <= outstandingOf(loan)
      : toOthers
        ? owner.trim() !== '' && what !== null && (what !== 'spending' || categoryId !== null) && (what !== 'loan' || lendDraft!.dueOn !== '')
        : isTransfer || asT || (categoryId !== null && !holding);
  const confirmLabel = refunding ? 'Confirm refund' : lend ? 'Confirm loan' : loan ? 'Confirm payback' : spending && chosen ? `Confirm ${peso(money(Math.abs(t.amount)), hide)} to ${chosen}` : 'Confirm';
  // One switch for how the item is filed. Money out can be lent; money in can be a refund or a payback.
  const mode: string = lend ? 'lend' : type;
  const modes = t.amount < 0
    ? [{ value: 'spend', label: 'Spend' }, { value: 'transfer', label: 'Transfer' }, ...(lending ? [{ value: 'lend', label: 'Lending' }] : [])]
    : [{ value: 'spend', label: 'Income' }, { value: 'transfer', label: 'Transfer' }, { value: 'refund', label: 'Refund' }, { value: 'payback', label: 'Payback' }];
  const pickMode = (v: string) => {
    setLent(v === 'lend');
    setPickedType(v === 'lend' ? 'spend' : (v as TxType));
  };
  const confirm = () => {
    if (refunding) return onFile(t, () => confirmRefund(supabase, { txnId: t.id, purchaseId: purchase?.id ?? null, categoryId: asksCategory ? categoryId : null, note }));
    if (lend) return onFile(t, () => createLoan(supabase, { txnId: t.id, borrower: lendDraft!.borrower, dueOn: lendDraft!.dueOn, from: sourceOfKey(lendDraft!.fromKey), note }, lendingEnv()));
    if (loan) return onFile(t, () => recordPayback(supabase, { loanId: loan.id, txnId: t.id, nextDue: t.amount < outstandingOf(loan) ? restDue : null }, lendingEnv()));
    if (toOthers)
      return onFile(t, () =>
        confirmOthers(supabase, { txnId: t.id, note, owner, what: what!, dueOn: lendDraft!.dueOn, categoryId: what === 'spending' ? categoryId : null, from: sourceOfKey(what === 'spending' ? NO_SOURCE : lendDraft!.fromKey) }, lendingEnv()),
      );
    onConfirm(t, isTransfer || asT ? null : categoryId, rule && !isTransfer && !asT, note, isTransfer || asT ? null : billId, asT, asT && otherId !== 'others' ? otherId : null);
  };

  const name = paired ? `${t.account} → ${paired.account}` : t.who;
  const kind = paired ? 'Transfer' : t.amount < 0 ? 'Money out' : 'Money in';
  const kv = (label: string, value: string) => (
    <View key={label} style={{ flex: 1, gap: 2 }}>
      <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase' }}>{label}</Text>
      <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{value}</Text>
    </View>
  );

  return (
    <DetailSheet
      name={name}
      meta={`${t.account} · ${t.source.toLowerCase()} · ${timeLabel(t.occurredAt)}`}
      onClose={onClose}
      onEdit={() => onEdit(t)}
      footer={
        <View style={[s.row, { paddingTop: 8 }]}>
          <PressScale
            onPress={confirm}
            disabled={!canConfirm || pending !== null}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canConfirm }}
            style={{ flex: 1 }}
            innerStyle={[s.btn, s.working, { backgroundColor: canConfirm ? c.accent : c.soft }]}
          >
            {pending === 'confirm' ? <ActivityIndicator size="small" color={c.onAccent} /> : null}
            <Text numberOfLines={1} style={{ color: canConfirm ? c.onAccent : c.muted, fontFamily: fonts.bodyBold, fontSize: 15 }}>
              {pending === 'confirm' ? 'Confirming…' : canConfirm ? confirmLabel : wrong ? 'Pick another type' : special ? 'Fill in the details' : holding && categoryId !== null ? 'Waiting for the other side' : 'Pick a category'}
            </Text>
          </PressScale>
          <PressScale onPress={() => onIgnore(t)} disabled={pending !== null} accessibilityRole="button" accessibilityLabel="Delete" innerStyle={[s.btn, s.working, { backgroundColor: c.errTint }]}>
            {pending === 'ignore' ? <ActivityIndicator size="small" color={c.err} /> : null}
            <Text style={{ color: c.err, fontFamily: fonts.bodyBold, fontSize: 15 }}>Delete</Text>
          </PressScale>
        </View>
      }
    >
    <View pointerEvents={pending ? 'none' : 'auto'} style={{ gap: 14, opacity: pending ? 0.6 : 1 }}>
      <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.band}>
        <Text style={{ color: '#B9C9DD', fontFamily: fonts.bodyBold, fontSize: 12 }}>{kind}</Text>
        {/* Money between your own accounts is neither in nor out. */}
        <Amount value={money(Math.abs(t.amount))} style={{ color: '#fff', fontFamily: fonts.display, fontSize: 30 }} />
        {t.status === 'pending' ? <Text style={{ color: '#D3EFE6', fontFamily: fonts.bodyBold, fontSize: 12 }}>Pending: not counted until you confirm</Text> : null}
      </LinearGradient>
      <View style={s.kv}>
        {kv('Account', paired ? `${t.account} → ${paired.account}` : isTransfer && t.peerAccount ? `${t.account} → ${t.peerAccount}` : t.account)}
        {kv('When', when(t.occurredAt, today))}
        {kv('Source', t.source)}
      </View>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Only the amount, merchant, time and that ID are kept. The raw notification text is not stored.</Text>

      {isTransfer ? (
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>A move between your accounts. It needs no category.</Text>
      ) : (
        <>
          <SlideSwitch label="Filed as" value={mode} onChange={pickMode} options={modes} />
          {wrong ? <Muted>{wrong}</Muted> : null}
          {spending ? (
            <Dropdown label="Category" value={categoryId} options={categories.map((x) => ({ value: x.id, label: x.name }))} onChange={setCategoryId} placeholder="Pick a category" />
          ) : null}
          {asT ? (
            <View style={{ gap: 6 }}>
              <CardStack
                label={t.amount < 0 ? 'Other account (the card, for a card payment)' : 'Other account (where it came from)'}
                noneLabel="Only this side"
                accounts={accounts.filter((a) => a.id !== t.accountId)}
                value={otherId === 'others' ? null : otherId}
                onChange={(v) => setOtherId(v || null)}
              />
              {lending && t.amount < 0 ? (
                <Choices label="Or someone else's account" options={[{ key: 'no', label: 'Not this' }, { key: 'yes', label: 'Someone else' }]} value={otherId === 'others' ? 'yes' : 'no'} onPick={(k) => setOtherId(k === 'yes' ? 'others' : null)} />
              ) : null}
              {otherId === 'others' ? null : <Muted>Pick one to add the other side too, if it did not send its own message.</Muted>}
            </View>
          ) : null}
          {refunding ? (
            <View style={{ gap: 10 }}>
              <Choices label="Which purchase is it for?" options={purchaseOptions(back, refunds, categoryNames, today, purchase)} value={purchase?.id ?? NO_PURCHASE} onPick={setBought} />
              {asksCategory ? <Choices label={purchase ? 'Category the purchase counts in' : 'Money goes back to'} options={categories.filter((x) => x.name !== 'Credit card payment').map((x) => ({ key: x.id, label: x.name }))} value={categoryId} onPick={setCategoryId} /> : null}
              <Effect>{refundEffect(t.amount, purchase, categoryNames.get(purchase?.categoryId ?? categoryId ?? '') ?? null)}</Effect>
            </View>
          ) : null}
          {toOthers ? (
            <View style={{ gap: 10 }}>
              <Field label="Whose account is it?">
                <Input value={owner} onChangeText={setOwner} maxLength={80} placeholder="Name, bank and last digits" accessibilityLabel="Whose account is it" />
              </Field>
              <Choices label="What is this?" options={[{ key: 'loan', label: 'A loan' }, { key: 'spending', label: 'Spending' }, { key: 'none', label: 'Not spending' }]} value={what} onPick={(k) => setWhat(k as OtherWhat)} />
              {what === 'loan' ? <LendFields ctx={toOthers} draft={{ ...lendDraft!, borrower: owner }} onChange={setDraft} amount={Math.abs(t.amount)} askWho={false} /> : null}
              {what === 'spending' ? (
                <>
                  <Choices label="Counts against" options={categories.filter((x) => x.name !== 'Credit card payment').map((x) => ({ key: x.id, label: x.name }))} value={categoryId} onPick={setCategoryId} />
                  {chosen ? <Muted>{pesoText(t.amount)} counts as spending in {chosen}.</Muted> : null}
                </>
              ) : null}
              {what === 'none' ? <SourcePicker ctx={toOthers} value={lendDraft!.fromKey} onChange={(fromKey) => setDraft({ ...lendDraft!, fromKey })} label="Take it from (optional)" /> : null}
            </View>
          ) : null}
          {lend ? <LendFields ctx={lend} draft={lendDraft!} onChange={setDraft} amount={Math.abs(t.amount)} /> : null}
          {loan ? (
            <View style={{ gap: 10 }}>
              <Choices label="Whose payback?" options={openLoans.map((l) => ({ key: l.id, label: `${l.borrower} · ${pesoText(outstandingOf(l))} owed` }))} value={loan.id} onPick={setLoanId} />
              {t.amount < outstandingOf(loan) ? <DateField label={`When will the other ${pesoText(outstandingOf(loan) - t.amount)} come?`} value={restDue} onChange={setRest} ctx={lending!.lend} /> : null}
              <Effect>
                {t.amount > outstandingOf(loan)
                  ? `This is more than ${loan.borrower} still owes (${pesoText(outstandingOf(loan))}).`
                  : paybackEffect(loan.from, t.amount, outstandingOf(loan), loan.borrower, t.amount < outstandingOf(loan) && /^\d{4}-\d{2}-\d{2}$/.test(restDue) ? restDue : null)}
              </Effect>
            </View>
          ) : null}
          {holding && !special ? (
            <Text accessibilityRole="alert" style={{ color: c.ink, fontFamily: fonts.body, fontSize: 13 }}>
              May be a transfer: waiting for the other side until {timeLabel(t.holdUntil!)}. Tap Transfer now, or confirm it as {t.amount < 0 ? 'spending' : 'income'} after that.
            </Text>
          ) : null}
          {spending && t.guess && categoryId === t.categoryId ? (
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
              Suggested from {t.guess === 'rule' ? 'your rule' : 'what you did before'}.
            </Text>
          ) : null}
          {spending && chosen && t.who !== 'Expense' ? (
            <View style={s.row}>
              <Text
                style={{
                  color: c.ink,
                  fontFamily: fonts.body,
                  fontSize: 14,
                  flex: 1,
                }}
              >
                Always put {t.who} under {chosen}
              </Text>
              <AppSwitch value={rule} onValueChange={setRule} label={`Always put ${t.who} under ${chosen}`} />
            </View>
          ) : null}
        </>
      )}

      {spending && t.amount < 0 && bills.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Pays a bill? It will show as sent on Now.</Text>
          <View style={s.chips}>
            <Chip label="No" on={billId === null} onPress={() => setBillId(null)} />
            {bills.map((b) => (
              <Chip key={b.id} label={b.name} on={billId === b.id} onPress={() => setBillId(b.id)} />
            ))}
          </View>
        </View>
      ) : null}

      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Note (optional)"
        placeholderTextColor={c.muted}
        maxLength={200}
        style={[s.input, { color: c.ink, backgroundColor: c.soft, fontFamily: fonts.body }]}
      />

    </View>
    </DetailSheet>
  );
}

/** One line of a list: avatar, name with a line under it, and the amount. */
function Line({ name, sub, amount, color, onPress, label }: { name: string; sub: ReactNode; amount: number; color: string; onPress: () => void; label: string }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[s.row, { minHeight: 56 }]}>
      <Avatar name={name} />
      <View style={{ flex: 1 }}>
        <Body bold>{name}</Body>
        <Text numberOfLines={2} style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{sub}</Text>
      </View>
      <Amount value={money(amount)} signed style={{ color }} />
    </Pressable>
  );
}

/** A day heading with what that day came to. */
function Day({ label, total }: { label: string; total: number | null }) {
  const c = useTheme();
  return (
    <View style={[s.row, { paddingTop: 6 }]}>
      <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' }}>{label}</Text>
      {total === null ? null : <Amount value={money(total)} style={{ color: c.muted, fontSize: 13 }} />}
    </View>
  );
}

/** The days in a list, in order, each with the net of what is not a move between your own accounts. */
function groupByDay<T extends { t: InboxTxn; into?: InboxTxn | null }>(items: T[], today: ReturnType<typeof isoDate>) {
  const days: { key: ReturnType<typeof manilaDate>; label: string; total: number | null; items: T[] }[] = [];
  for (const it of items) {
    const key = manilaDate(it.t.occurredAt);
    let day = days[days.length - 1];
    if (!day || day.key !== key) {
      day = { key, label: relativeDay(key, today), total: null, items: [] };
      days.push(day);
    }
    day.items.push(it);
    if (!it.into && it.t.kind !== 'transfer') day.total = (day.total ?? 0) + it.t.amount;
  }
  return days;
}

export default function Inbox() {
  const c = useTheme();
  const { data, error, refreshing, reload } = useLoad(() => loadInbox(supabase));
  const [view, setView] = useState<'check' | 'all'>('check');
  // Once saved, an ignored row leaves and a confirmed one turns confirmed before the fresh data arrives.
  const [ignored, setIgnored] = useState<Set<string>>(new Set());
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set());
  // Rows being saved right now.
  const [working, setWorking] = useState<Record<string, 'confirm' | 'ignore'>>({});
  const toast = useToast();
  const { queued, remove: removeQueued } = useSync();
  const cards =useStackAccounts(data?.accounts ?? []);
  const [editing, setEditing] = useState<InboxTxn | null>(null);
  const today = useMemo(() => isoDate(todayManila()), []);
  const [page, setPage] = useState(1);
  const ask = useConfirm();
  type Open = InboxTxn & { paired?: InboxTxn | null };
  const [open, setOpen] = useState<Open | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [filtering, setFiltering] = useState(false);
  // Cutoffs run payday to payday: a cutoff starts the day after the first payday and on the second.
  const [cutoffs, setCutoffs] = useState<CutoffSettings>(DEFAULT_CUTOFFS);
  useEffect(() => {
    let live = true;
    void applyHolidayChanges(supabase)
      .then(() => supabase.from('user_settings').select('first_payday_day, second_payday_day').maybeSingle())
      .then(({ data: d }) => {
        if (live && d) setCutoffs(cutoffSettingsFromPaydays(Number(d.first_payday_day), Number(d.second_payday_day)));
      });
    return () => {
      live = false;
    };
  }, []);

  const txns = (data?.txns ?? [])
    .filter((t) => !ignored.has(t.id))
    .map((t) => (confirmed.has(t.id) ? { ...t, status: 'confirmed' as const } : t));
  const rows = mergeTransfers(txns);
  // The two sides of a transfer are one card, as they are one row in All activity.
  const pending = mergeTransfers(txns.filter((t) => t.status === 'pending')).map((r) => ({ ...r.t, paired: r.into }));
  // Captures no account has claimed sit in the same list, among the others by time, and ask which account they belong to.
  const held = useHeldItems();
  const heldAccounts = useHeldAccounts();
  const toCheck = [
    ...pending.map((t) => ({
      at: Date.parse(t.occurredAt),
      t,
      h: null as null,
    })),
    ...(heldAccounts ? held.map((h) => ({ at: h.postTime, t: null as null, h })) : []),
  ].sort((a, b) => b.at - a.at);

  // The row dims while it saves. Saved, it leaves To check; failed, it stays and a toast says why.
  async function act(t: InboxTxn, kind: 'confirm' | 'ignore', run: () => Promise<{ ok: true } | { error: string }>) {
    const set = kind === 'confirm' ? setConfirmed : setIgnored;
    // Both sides of a transfer answer together.
    const ids = [t.id, ...(t.kind === 'transfer' && t.peerId ? [t.peerId] : [])];
    const without = (cur: Set<string>) => {
      const n = new Set(cur);
      ids.forEach((id) => n.delete(id));
      return n;
    };
    setWorking((w) => ({ ...w, [t.id]: kind }));
    const r = await run().catch(() => ({ error: 'Check your connection.' }));
    setWorking((w) => Object.fromEntries(Object.entries(w).filter(([id]) => id !== t.id)));
    if ('error' in r) {
      toast(`Not saved. ${r.error}`, 'bad');
      return false;
    }
    set((cur) => new Set([...cur, ...ids]));
    toast(kind === 'confirm' ? `Confirmed ${t.who}.` : `${t.who} set aside as not yours.`);
    await reload();
    set(without);
    return true;
  }

  // The line under a name: account, time, then what it is filed as.
  const subline = (t: InboxTxn, into: InboxTxn | null | undefined, refunds: InboxData['refunds']) =>
    [
      into ? 'Transfer' : t.account,
      timeLabel(t.occurredAt),
      refunds.refunded.includes(t.id) && t.status === 'confirmed' ? 'refunded' : '',
      refunds.links[t.id]?.auto ? 'filed automatically' : '',
      into && !t.loanTag
        ? t.otherOwner ? `to ${t.otherOwner} (others)` : ''
        : t.status === 'pending' ? 'pending' : refundLabel(t, refunds) ? refundLabel(t, refunds) : t.loanTag ? t.loanTag : t.otherOwner ? `to ${t.otherOwner} (others)` : t.categoryName ?? '',
    ]
      .filter(Boolean)
      .join(' · ');
  const amountColor = (t: InboxTxn, into: InboxTxn | null | undefined) => (t.status === 'pending' ? c.gold : into ? c.ink : t.amount > 0 ? c.accentText : t.amount < 0 ? c.err : c.ink);

  // All activity: search and the Filter sheet narrow the rows before they are paged.
  const matches = (f: Filter, r: { t: InboxTxn; into?: InboxTxn | null }) => {
    const rg = dateRange(f, today, cutoffs);
    const day = manilaDate(r.t.occurredAt);
    if (rg.from && day < rg.from) return false;
    if (rg.to && day > rg.to) return false;
    if (f.account !== 'all' && r.t.accountId !== f.account && r.into?.accountId !== f.account) return false;
    if (f.category !== 'all' && r.t.categoryId !== f.category) return false;
    const q = search.trim().toLowerCase();
    return q === '' || `${r.t.who} ${r.t.account} ${r.into?.account ?? ''} ${r.t.categoryName ?? ''}`.toLowerCase().includes(q);
  };
  const shown = rows.filter((r) => matches(filter, r));
  const safeShown = Math.min(page, Math.max(1, Math.ceil(shown.length / PAGE)));
  const pageRows = shown.slice((safeShown - 1) * PAGE, safeShown * PAGE);

  async function remove(row: InboxTxn) {
    const ok = await ask({ title: 'Delete this item?', message: `${row.who} will be set aside as not yours and will not count.`, confirmLabel: 'Delete', cancelLabel: 'Keep', danger: true });
    if (!ok) return;
    if (await act(row, 'ignore', () => ignoreTransaction(supabase, row.id))) setOpen(null);
  }

  const toCheckRows = toCheck.filter((i) => i.t).map((i) => ({ t: i.t as InboxTxn, into: i.t!.paired }));

  return (
    <Screen title="Inbox" refreshing={refreshing} onRefresh={reload}>
      <SlideSwitch
        label="Inbox view"
        value={view}
        onChange={(v) => {
          setView(v as 'check' | 'all');
          setPage(1);
        }}
        options={[
          { value: 'check', label: `To check (${toCheck.length})` },
          { value: 'all', label: 'All' },
        ]}
      />

      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? <Loading shape="inbox" /> : null}

      {queued.filter((q) => q.lastError !== null).map((q) => (
        <Card key={q.row.id}>
          <Text style={{ color: c.err, fontFamily: fonts.bodyBold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' }}>Not accepted</Text>
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Body bold>{q.row.merchant ?? 'Expense'}</Body>
              <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Saved offline, but the server rejected it. {q.lastError}</Text>
            </View>
            <Amount value={money(Math.abs(q.row.amount))} style={{ color: c.err }} />
          </View>
          <PressScale onPress={() => void removeQueued(q.row.id)} accessibilityRole="button" accessibilityLabel={`Delete ${q.row.merchant ?? 'expense'}`} innerStyle={[s.btn, { backgroundColor: c.errTint }]}>
            <Text style={{ color: c.err, fontFamily: fonts.bodyBold, fontSize: 15 }}>Delete</Text>
          </PressScale>
        </Card>
      ))}

      {data && view === 'check' ? (
        toCheck.length === 0 ? (
          <Card>
            <Body bold>All caught up</Body>
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>Balances are current as of now.</Text>
          </Card>
        ) : (
          <>
            {heldAccounts ? held.map((h) => <HeldCard key={h.hash} h={h} accounts={heldAccounts} categories={data.categories} today={today} />) : null}
            {toCheckRows.length > 0 ? (
              <Card>
                {groupByDay(toCheckRows, today).map((day) => (
                  <View key={day.key} style={{ gap: 4 }}>
                    <Day label={day.label} total={day.total} />
                    {day.items.map(({ t, into }) => (
                      <Line
                        key={t.id}
                        name={into ? `${t.account} → ${into.account}` : t.who}
                        sub={subline(t, into, data.refunds)}
                        amount={into ? Math.abs(t.amount) : t.amount}
                        color={amountColor(t, into)}
                        label={`Open ${t.who}`}
                        onPress={() => setOpen({ ...t, paired: into })}
                      />
                    ))}
                  </View>
                ))}
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Pending spends are not counted until you confirm.</Text>
              </Card>
            ) : null}
          </>
        )
      ) : null}

      {data && view === 'all' ? (
        txns.length === 0 ? (
          <Notice>Nothing yet. Spending you add with + shows up here.</Notice>
        ) : (
          <Card>
            <View style={s.row}>
              <TextInput
                value={search}
                onChangeText={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                placeholder="Search a shop or a person"
                placeholderTextColor={c.muted}
                accessibilityLabel="Search"
                style={[s.input, { flex: 1, borderRadius: 999, color: c.ink, backgroundColor: c.soft, fontFamily: fonts.body }]}
              />
              <PressScale onPress={() => setFiltering(true)} accessibilityRole="button" accessibilityLabel="Filter" innerStyle={[s.btn, { backgroundColor: isFiltered(filter) ? c.accent : c.soft }]}>
                <Text style={{ color: isFiltered(filter) ? c.onAccent : c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>Filter</Text>
              </PressScale>
            </View>
            {shown.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>Nothing matches.</Text> : null}
            {groupByDay(pageRows, today).map((day) => (
              <View key={day.key} style={{ gap: 4 }}>
                <Day label={day.label} total={day.total} />
                {day.items.map(({ t, into }) => (
                  <Line
                    key={t.id}
                    name={into ? `${t.account} → ${into.account}` : t.who}
                    sub={subline(t, into, data.refunds)}
                    amount={into ? Math.abs(t.amount) : t.amount}
                    color={amountColor(t, into)}
                    label={`Open ${into ? `the transfer from ${t.account} to ${into.account}` : t.who}`}
                    onPress={() => setOpen({ ...t, paired: into })}
                  />
                ))}
              </View>
            ))}
            <Pager page={safeShown} size={PAGE} total={shown.length} onPage={setPage} />
          </Card>
        )
      ) : null}
      {open && data ? (
        <ItemSheet
          key={open.id}
          t={open}
          paired={open.paired}
          onClose={() => setOpen(null)}
          categories={data.categories}
          accounts={cards}
          pending={working[open.id] ?? null}
          bills={data.bills}
          lending={data.lending}
          refunds={data.refunds}
          onFile={(row, run) => void act(row, 'confirm', run).then((ok) => ok && setOpen(null))}
          today={today}
          onConfirm={(row, categoryId, rule, note, billId, asTransfer, otherAccountId) =>
            act(row, 'confirm', () =>
              confirmTransaction(supabase, {
                id: row.id,
                categoryId,
                rule,
                note,
                billId,
                asTransfer,
                otherAccountId,
                newId: Crypto.randomUUID(),
              }),
            ).then((ok) => ok && setOpen(null))
          }
          onIgnore={(row) => void remove(row)}
          onEdit={(row) => {
            setOpen(null);
            setEditing(row);
          }}
        />
      ) : null}
      {filtering && data ? (
        <FilterSheet
          value={filter}
          accounts={data.accounts}
          categories={data.categories}
          count={(f) => rows.filter((r) => matches(f, r)).length}
          onApply={(f) => {
            setFilter(f);
            setPage(1);
            setFiltering(false);
          }}
          onClose={() => setFiltering(false)}
        />
      ) : null}
      {editing && data ? (
        <InboxEditSheet
          t={editing}
          otherSide={canSplit(editing, txns) ? (txns.find((x) => x.id === editing.peerId) ?? null) : null}
          accounts={data.accounts}
          categories={data.categories}
          lending={data.lending}
          refunds={data.refunds}
          today={today}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            toast(message);
            void reload();
          }}
        />
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 40,
    borderRadius: 999,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    minHeight: 48,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  btn: {
    minHeight: 48,
    borderRadius: 999,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  working: { flexDirection: 'row', gap: 8 },
  band: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, gap: 2 },
  kv: { flexDirection: 'row', gap: 12 },
});
