import { useState } from 'react';
import { Text, View } from 'react-native';
import { money, parsePesos, sum } from '@/lib/domain/money';
import { loadLendingContext } from '@/lib/lending/context';
import { dueBadge, historyRows, loanLine, pesoText } from '@/lib/lending/forms';
import { daysLate, outstandingOf, paidOf, sortLoans, writtenOffOf, type Loan } from '@/lib/lending/model';
import { sourceOfKey } from '@/lib/lending/sources';
import { createLoan, removeLoan } from '@/lib/lending/write';
import { relativeDay, shortDate } from '@/lib/now/format';
import { manilaDate } from '@/lib/now/summary';
import { CardStack } from '~/components/CardStack';
import { DateInput } from '~/components/DateInput';
import { useToast } from '~/components/Toast';
import { DebtCard, DebtHero, DebtSheet, DebtTabs, FilterPills, HeaderAdd, Initial, SheetFooter, StatTiles, TimelineCard } from '~/components/Debts';
import { Choices, LendFields, LoanActions, lendingEnv, newDraft, type LendDraft, type Mode } from '~/components/Lending';
import { Field, Input, Sheet, SheetActions } from '~/components/Sheet';
import { useConfirm } from '~/components/Confirm';
import { Body, Loading, Notice, Screen } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { useStackAccounts } from '~/lib/stack';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

type Data = Awaited<ReturnType<typeof loadLendingContext>>;
type Filter = 'all' | 'late' | 'soon' | 'paid';

const COLORS = ['#4A7FE8', '#C08A12', '#12987A', '#7A3FB8', '#B83A86', '#0F7A95'];

/** Money lent by hand: cash, or something already recorded that the app did not file as a loan. */
function LendSheet({ data, onClose, onSaved }: { data: Data; onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState<LendDraft>(() => newDraft(data.lend));
  const [recorded, setRecorded] = useState('');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState(data.payback.accounts[0]?.id ?? '');
  const cards = useStackAccounts(data.payback.accounts);
  const [date, setDate] = useState<string>(data.lend.today);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picked = data.outgoing.find((o) => o.id === recorded);

  const save = async () => {
    setBusy(true);
    setProblem(null);
    const r = await createLoan(
      supabase,
      { borrower: draft.borrower, dueOn: draft.dueOn, from: sourceOfKey(draft.fromKey), note, ...(picked ? { txnId: picked.id } : { manual: { amount, accountId: accountId || null, date } }) },
      lendingEnv(),
    );
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved();
  };

  return (
    <Sheet title="Lend money" icon="people-outline" subtitle="Cash or money the app did not catch" onClose={onClose}>
      {data.outgoing.length > 0 ? (
        <Choices
          label="Is it already recorded?"
          options={[{ key: '', label: 'No, add it now' }, ...data.outgoing.slice(0, 8).map((o) => ({ key: o.id, label: `${pesoText(o.amount)} · ${o.accountName} · ${relativeDay(manilaDate(o.occurredAt), data.lend.today)}` }))]}
          value={recorded}
          onPick={setRecorded}
        />
      ) : null}
      {picked ? null : (
        <>
          <Field label="Amount (₱)">
            <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Amount" />
          </Field>
          <Field label="Lent on">
            <DateInput label="Lent on" value={date} onChange={setDate} max={data.lend.today} />
          </Field>
          <CardStack label="Money left from" noneLabel="Cash that no account tracks" accounts={cards} value={accountId} onChange={setAccountId} />
        </>
      )}
      <LendFields ctx={data.lend} draft={draft} onChange={setDraft} amount={picked ? -picked.amount : (parsePesos(amount.trim()) ?? null)} />
      <Field label="Note (optional)">
        <Input value={note} onChangeText={setNote} maxLength={200} accessibilityLabel="Note" />
      </Field>
      <SheetActions onClose={onClose} onSave={() => void save()} busy={busy} saveLabel="Save loan" problem={problem} />
    </Sheet>
  );
}

/** One loan: initial, three tiles, history, and Update (grows) with a red Remove to its right. The Edit icon opens Update on its Postponed step. */
function LoanSheet({ loan, data, color, onClose, onUpdated, onRemove }: { loan: Loan; data: Data; color: string; onClose: () => void; onUpdated: () => void; onRemove: () => Promise<void> }) {
  const c = useTheme();
  const { hide } = useHide();
  const owed = outstandingOf(loan);
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const opened = (m: Mode) => setMode((now) => (now === m ? null : m));
  return (
    <DebtSheet
      lead={<Initial name={loan.borrower} color={color} />}
      title={loan.borrower}
      subtitle={loanLine(loan)}
      onClose={onClose}
      onEdit={owed > 0 ? () => setMode('postpone') : undefined}
      footer={
        <SheetFooter
          primary={{ label: 'Update', onPress: () => opened('ask'), disabled: owed === 0 }}
          danger={{
            label: busy ? 'Removing…' : 'Remove',
            disabled: busy,
            onPress: () => {
              setBusy(true);
              void onRemove().finally(() => setBusy(false));
            },
          }}
        />
      }>
      <StatTiles items={[{ label: 'Lent', value: loan.amount }, { label: 'Back', value: paidOf(loan) }, { label: 'Left', value: owed }]} />
      {mode !== null && owed > 0 ? <LoanActions key={mode} loan={loan} ctx={data.payback} initialMode={mode} onDone={onUpdated} /> : null}
      {loan.note ? <Body>{loan.note}</Body> : null}
      <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 15 }}>History</Text>
      {historyRows(loan).map((h) => (
        <View key={h.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.body, fontSize: 13 }}>{h.text}</Text>
          <Text style={{ color: h.amount !== null && h.amount > 0 ? c.accentText : c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>
            {h.amount === null ? h.side : `${h.amount > 0 ? '+' : '−'}${peso(money(Math.abs(h.amount)), hide)}`}
          </Text>
        </View>
      ))}
    </DebtSheet>
  );
}

export default function Lending() {
  const { data, error, refreshing, reload } = useLoad(() => loadLendingContext(supabase));
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [problem, setProblem] = useState<string | null>(null);
  const toast = useToast();
  const ask = useConfirm();

  const all = data?.loans ?? [];
  const { open, paid } = sortLoans(all);
  const today = data?.lend.today;
  const late = today ? open.filter((l) => dueBadge(l, today).late) : [];
  const soon = open.filter((l) => !late.includes(l));
  const shown = filter === 'late' ? late : filter === 'soon' ? soon : filter === 'paid' ? paid : open;
  const color = (l: Loan) => COLORS[Math.max(0, all.findIndex((x) => x.id === l.id)) % COLORS.length]!;
  const detail = all.find((l) => l.id === openId);
  const nextBack = open.map((l) => l.dueOn).sort()[0];
  const horizon = today ? Math.max(30, ...open.map((l) => -daysLate(l, today))) : 30;

  const remove = async (l: Loan) => {
    if (!(await ask({ title: 'Remove this loan?', goes: 'Entries added here are deleted.', stays: 'Ones from your bank go back to the Inbox.', confirmLabel: 'Remove', cancelLabel: 'Keep it', danger: true }))) return;
    const r = await removeLoan(supabase, l.id);
    if ('error' in r) {
      setOpenId(null);
      setProblem(r.error);
    } else {
      setOpenId(null);
      toast('Loan removed.');
      void reload();
    }
  };

  return (
    <Screen title="Debts" refreshing={refreshing} onRefresh={reload} heroEye action={<HeaderAdd label="+ Lend" onPress={() => setAdding(true)} />}>
      <DebtTabs current="lending" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {!data && !error ? <Loading shape="loans" /> : null}
      {data && !data.ready ? <Notice>Lending needs the latest database update (the rev-60 migration).</Notice> : null}
      {data?.ready && today ? (
        <>
          <DebtHero
            label="STILL OWED TO YOU"
            amount={sum(open.map(outstandingOf))}
            chips={[`${open.length} ${open.length === 1 ? 'loan' : 'loans'}`, ...(late.length > 0 ? [`${late.length} late`] : []), ...(nextBack ? [`Next back ${shortDate(nextBack)}`] : [])]}
          />

          <FilterPills<Filter>
            options={[{ value: 'all', label: `All ${open.length}` }, { value: 'late', label: `Late ${late.length}` }, { value: 'soon', label: `Due soon ${soon.length}` }, { value: 'paid', label: `Paid ${paid.length}` }]}
            value={filter}
            onChange={setFilter}
          />

          {all.length === 0 ? <Notice>No loans yet. Tap + Lend to add money you lent.</Notice> : shown.length === 0 ? <Notice>Nothing here.</Notice> : null}
          {shown.map((l) => {
            const owed = outstandingOf(l);
            const badge = dueBadge(l, today);
            return (
              <DebtCard
                key={l.id}
                lead={<Initial name={l.borrower} color={color(l)} />}
                title={l.borrower}
                line={loanLine(l)}
                pill={owed === 0 ? { text: writtenOffOf(l) > 0 ? 'Written off' : 'Paid' } : { text: badge.text, warn: badge.late }}
                left={{ value: l.amount, label: 'lent' }}
                right={{ value: owed, label: 'still owed' }}
                onPress={() => setOpenId(l.id)}
              />
            );
          })}

          {open.length > 0 ? (
            <TimelineCard
              title="When each one comes back"
              rows={[...open]
                .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
                .map((l) => {
                  const isLate = dueBadge(l, today).late;
                  return { id: l.id, name: l.borrower, fraction: isLate ? 1 : Math.max(0.08, 1 - -daysLate(l, today) / horizon), color: isLate ? '#C08A12' : color(l), when: isLate ? 'Overdue' : shortDate(l.dueOn) };
                })}
            />
          ) : null}
        </>
      ) : null}
      {adding && data ? (
        <LendSheet
          data={data}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            toast('Loan saved.');
            void reload();
          }}
        />
      ) : null}
      {data && detail && !adding ? (
        <LoanSheet
          key={detail.id}
          loan={detail}
          data={data}
          color={color(detail)}
          onClose={() => setOpenId(null)}
          onRemove={() => remove(detail)}
          onUpdated={() => {
            setOpenId(null);
            toast(`${detail.borrower}’s loan updated.`);
            void reload();
          }}
        />
      ) : null}
    </Screen>
  );
}
