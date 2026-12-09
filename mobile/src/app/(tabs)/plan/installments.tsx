import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { money } from '@/lib/domain/money';
import { loadLoanAccounts, type LoanAccount } from '@/lib/installments/accounts';
import { loadInstallments, saveInstallment, deleteInstallment } from '@/lib/installments/save';
import { blankDraft, dayText, draftInput, draftOf, filterLoans, filterOptions, loanTotals, loanViews, monthText, payoffTimeline, previewDraft, scheduleRows, type LoanDraft, type LoanFilter, type LoanView } from '@/lib/installments/view';
import { todayManila } from '@/lib/plans/validate';
import { CardStack } from '~/components/CardStack';
import { DateInput } from '~/components/DateInput';
import { Field, Input, Sheet } from '~/components/Sheet';
import { SlideSwitch } from '~/components/SlideSwitch';
import { Stepper } from '~/components/Stepper';
import { useToast } from '~/components/Toast';
import { useConfirm } from '~/components/Confirm';
import { DebtCard, DebtHero, DebtSheet, DebtTabs, FilterPills, HeaderAdd, Ring, SheetFooter, StatTiles, TimelineCard } from '~/components/Debts';
import { Body, Loading, Notice, Screen } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

const kindText = (kind: string) => (kind === 'loan' ? 'Loan' : 'Card');
const cutoffText = (cutoff: string) => (cutoff === 'first' ? '1st cutoff' : '2nd cutoff');

function usePeso() {
  const { hide } = useHide();
  return (value: number) => peso(money(value), hide);
}

function DetailSheet({ loan, account, today, onClose, onEdit, onDeleted }: { loan: LoanView; account?: LoanAccount; today: string; onClose: () => void; onEdit: () => void; onDeleted: () => void }) {
  const c = useTheme();
  const show = usePeso();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const p = loan.plan;
  const muted = { color: c.muted, fontFamily: fonts.body, fontSize: 13 };

  async function remove() {
    setBusy(true);
    setProblem(null);
    const r = await deleteInstallment(supabase, p.id);
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onDeleted();
  }
  const confirm = useConfirm();
  const ask = async () => {
    if (await confirm({ title: `Delete ${p.name}?`, goes: 'Its budget line goes with it.', stays: 'Spending already recorded stays.', confirmLabel: 'Delete', danger: true })) void remove();
  };

  return (
    <DebtSheet
      lead={<Ring percent={loan.percent} color={loan.color} />}
      title={p.name}
      subtitle={`${kindText(p.kind)}${p.rate_bp > 0 ? ` · ${p.rate_bp / 100}% a year` : ''} · ${account ? `paid from ${account.name}, ` : ''}${cutoffText(p.cutoff)}`}
      onClose={onClose}
      footer={<SheetFooter problem={problem} primary={{ label: 'Edit loan', onPress: onEdit, disabled: busy }} danger={{ label: busy ? 'Deleting…' : 'Delete', onPress: ask, disabled: busy }} />}>
      <StatTiles items={[{ label: 'Paid', value: loan.paidAmount }, { label: 'Left', value: loan.remainingAmount }, { label: 'Interest', value: loan.interest }]} />
      <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 15 }}>Schedule</Text>
      {scheduleRows(p, today).map((r) => (
        <View key={r.seq} style={s.row}>
          <View style={[s.dot, { backgroundColor: r.state === 'paid' ? c.accent : r.state === 'next' ? c.gold : c.line }]} />
          <View style={{ flex: 1 }}>
            <Body bold>Payment {r.seq}</Body>
            <Text style={muted}>{dayText(r.dueOn, today)}{r.state === 'upcoming' ? '' : ` · ${r.state}`}</Text>
          </View>
          <Body bold>{show(r.amount)}</Body>
        </View>
      ))}
    </DebtSheet>
  );
}

function FormSheet({ start, accounts, today, onClose, onSaved }: { start: LoanDraft; accounts: LoanAccount[]; today: string; onClose: () => void; onSaved: () => void }) {
  const c = useTheme();
  const show = usePeso();
  const [d, setD] = useState(start);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof LoanDraft>(k: K, v: LoanDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const preview = previewDraft(d, today);
  const muted = { color: c.muted, fontFamily: fonts.body, fontSize: 13 };

  async function save() {
    setProblem(null);
    const input = draftInput(d);
    if (!input) return setProblem('Enter the amounts as pesos, like 36,000.');
    setBusy(true);
    const r = await saveInstallment(supabase, input);
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved();
  }

  return (
    <Sheet
      title={d.id ? 'Edit loan' : 'New loan'}
      icon="card-outline"
      subtitle="A card plan or loan paid in monthly parts"
      onClose={onClose}
      footer={
        <View style={{ gap: 8 }}>
          {preview.ok ? <Text style={muted}><Text style={{ color: c.ink, fontFamily: fonts.bodyBold }}>{show(preview.summary.payment)} a month</Text> from the {cutoffText(d.cutoff)}.</Text> : null}
          {problem ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
          <Pressable onPress={save} disabled={busy} accessibilityRole="button" accessibilityState={{ busy }} style={[s.btn, { backgroundColor: c.accent, opacity: busy ? 0.6 : 1 }]}>
            <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>{busy ? 'Saving…' : 'Save loan'}</Text>
          </Pressable>
        </View>
      }>
      <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
        <Text style={[s.heroLabel, { fontFamily: fonts.bodyBold }]}>EACH MONTH</Text>
        <Text style={[s.heroAmount, { fontFamily: fonts.display }]}>{preview.ok ? show(preview.summary.payment) : '—'}</Text>
        <Text style={[s.heroSub, { fontFamily: fonts.body }]}>
          {preview.ok ? `${d.months} ${d.months === 1 ? 'payment' : 'payments'} · ${show(preview.summary.interest)} interest · ends ${monthText(preview.summary.endsOn)}` : preview.error}
        </Text>
      </LinearGradient>
      <Field label="Name">
        <Input value={d.name} onChangeText={(v) => set('name', v)} maxLength={60} placeholder="Phone on bank card" />
      </Field>
      <SlideSwitch label="Type" value={d.kind} onChange={(v) => set('kind', v as LoanDraft['kind'])} options={[{ value: 'card', label: 'Card plan' }, { value: 'loan', label: 'Loan' }]} />
      <Field label={d.kind === 'loan' ? 'Loan amount (₱)' : 'Price (₱)'}>
        <Input value={d.price} onChangeText={(v) => set('price', v)} keyboardType="decimal-pad" />
      </Field>
      <Field label="Down payment (₱, optional)">
        <Input value={d.down} onChangeText={(v) => set('down', v)} keyboardType="decimal-pad" />
      </Field>
      <Stepper label="Monthly payments" value={d.months} min={1} max={600} onChange={(v) => set('months', v)} />
      <Field label="Interest a year (%)">
        <Input value={d.rate} onChangeText={(v) => set('rate', v)} keyboardType="decimal-pad" />
      </Field>
      <Field label="First payment on">
        <DateInput label="First payment on" value={d.firstDueOn} onChange={(v) => set('firstDueOn', v)} />
      </Field>
      <Field label="Cutoff">
        <SlideSwitch label="Cutoff" value={d.cutoff} onChange={(v) => set('cutoff', v as LoanDraft['cutoff'])} options={[{ value: 'first', label: '1st cutoff' }, { value: 'second', label: '2nd cutoff' }]} />
      </Field>
      <CardStack
        label="Account (optional)"
        noneLabel="Not tied to an account"
        value={d.accountId}
        onChange={(v) => set('accountId', v)}
        accounts={accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, color: a.color, balanceText: `${show(a.balance)}${a.owed ? ' owed' : ''}` }))}
      />
      {preview.ok ? (
        <View style={[s.calc, { backgroundColor: c.soft }]}>
          {([['Financed', preview.summary.financed], ['Interest', preview.summary.interest], ['Total', preview.summary.total]] as const).map(([label, value]) => (
            <View key={label} style={s.between}>
              <Body bold={label === 'Total'}>{label}</Body>
              <Body bold>{show(value)}</Body>
            </View>
          ))}
        </View>
      ) : null}
      <Text style={muted}>
        Saving adds or updates one line in Budget (in a Loans category) for the monthly payment, from the first payment month to the last. A payment counts as paid once its date has passed.
      </Text>
    </Sheet>
  );
}

export default function Loans() {
  const show = usePeso();
  const toast = useToast();
  const today = todayManila();
  const { data, error, refreshing, reload } = useLoad(async () => {
    const [plans, accounts] = await Promise.all([loadInstallments(supabase), loadLoanAccounts(supabase)]);
    return { ...plans, accounts };
  });
  const [filter, setFilter] = useState<LoanFilter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<LoanDraft | null>(null);

  const list = loanViews(data?.plans ?? [], today);
  const totals = loanTotals(list);
  const shown = filterLoans(list, filter);
  const timeline = payoffTimeline(list, today);
  const detail = list.find((x) => x.plan.id === openId);
  // The toast comes after the sheet is gone: a native modal draws above it.
  const done = (message: string) => {
    setForm(null);
    setOpenId(null);
    toast(message);
    void reload();
  };

  return (
    <Screen title="Debts" refreshing={refreshing} onRefresh={reload} heroEye action={<HeaderAdd label="+ Loan" onPress={() => setForm(blankDraft(today))} />}>
      <DebtTabs current="loans" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? <Loading shape="loans" /> : null}
      {data?.missing ? <Notice>Loans need a database update first: apply supabase/migrations/20261210000000_installment_plans.sql, then pull down to refresh.</Notice> : null}
      {data && !data.missing ? (
        <>
          <DebtHero
            label="STILL TO PAY"
            amount={totals.owed}
            chips={[`${show(totals.monthly)} a month`, totals.debtFree ? `Debt free by ${monthText(totals.debtFree)}` : 'Nothing left to pay', `${show(totals.paid)} paid so far`]}
          />

          <FilterPills options={filterOptions(list).map((o) => ({ value: o.value, label: o.label.replace('Card plans', 'Card') }))} value={filter} onChange={setFilter} />

          {data.plans.length === 0 ? <Notice>No loans yet. Add a card plan or a loan and it appears in your budget as its own line.</Notice> : shown.length === 0 ? <Notice>Nothing here.</Notice> : null}
          {shown.map((x) => (
            <DebtCard
              key={x.plan.id}
              lead={<Ring percent={x.percent} color={x.color} />}
              title={x.plan.name}
              line={`${kindText(x.plan.kind)} · ${x.paid} of ${x.count} paid`}
              pill={{ text: x.nextDue ? `Next ${dayText(x.nextDue, today)}` : `Finished ${monthText(x.endsOn)}` }}
              left={{ value: x.payment, label: 'a month' }}
              right={{ value: x.remainingAmount, label: 'left' }}
              onPress={() => setOpenId(x.plan.id)}
            />
          ))}

          {timeline ? <TimelineCard title="When each one ends" rows={timeline.rows.map((r) => ({ id: r.id, name: r.name, fraction: r.fraction, color: r.color, when: monthText(r.endsOn) }))} footer={['Today', String(timeline.endYear)]} /> : null}
        </>
      ) : null}
      {data && form ? <FormSheet start={form} accounts={data.accounts} today={today} onClose={() => setForm(null)} onSaved={() => done('Loan saved.')} /> : null}
      {data && detail && !form ? (
        <DetailSheet
          loan={detail}
          account={data.accounts.find((a) => a.id === detail.plan.account_id)}
          today={today}
          onClose={() => setOpenId(null)}
          onEdit={() => {
            setOpenId(null);
            setForm(draftOf(detail.plan));
          }}
          onDeleted={() => done('Loan deleted.')}
        />
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  two: { flexDirection: 'row', gap: 8 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  hero: { borderRadius: 14, padding: 16, gap: 4 },
  heroLabel: { color: '#bfe9dc', fontSize: 12, letterSpacing: 0.8 },
  heroAmount: { color: '#ffffff', fontSize: 32, lineHeight: 38 },
  heroSub: { color: '#d3efe6', fontSize: 13 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  pill: { color: '#E8EEF7', backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, overflow: 'hidden' },
  stat: { flex: 1, borderRadius: 8, padding: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  calc: { borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
  track: { flex: 1, height: 10, borderRadius: 5 },
});
