import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { YearMonth } from '@/lib/domain/dates';
import { formatPesos, money, parsePesos, type Money } from '@/lib/domain/money';
import { planBonuses } from '@/lib/engine/bonus';
import { buildMonthPay, savingsPlanPerCutoff } from '@/lib/engine/payslip';
import type { Allowance, PayCutoff } from '@/lib/engine/types';
import { editKey, removeMonthEdits, saveMonthEdits } from '@/lib/pay/month-edits';
import { saveOtherDeductions, type OtherDeductionDraft } from '@/lib/pay/other-deduction';
import { saveSavingsPlan } from '@/lib/pay/savings-plan';
import { salaryAt, type SalaryInput } from '@/lib/salary/view';
import { useConfirm } from '~/components/Confirm';
import { Dropdown } from '~/components/Dropdown';
import { SaveRow } from '~/components/SaveRow';
import { useRun } from '~/components/SalarySheets';
import { Field, Input, Sheet } from '~/components/Sheet';
import { SlideSwitch } from '~/components/SlideSwitch';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { layoutAt, saveFromMonth, saveLayoutForMonth, saveLineAmountForMonth, setAllowanceAmount, type Layout } from '~/lib/payslipSave';
import { resetTemplates } from '~/lib/salaryEvents';
import { setAllowance } from '~/lib/salaryWrite';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (m: string) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
export type Bonuses = ReturnType<typeof planBonuses>;

const CUTOFFS = [
  { value: 'first', label: '1st cutoff' },
  { value: 'second', label: '2nd cutoff' },
];

const note = (c: ReturnType<typeof useTheme>) => ({ color: c.muted, fontFamily: fonts.body, fontSize: 13 }) as const;

/** What a line comes to with nothing typed on it, so clearing the box has something to go back to. */
function computedAmount(input: SalaryInput, month: YearMonth, bonuses: Bonuses, cutoff: PayCutoff, index: number): Money | null {
  const lay = layoutAt(input, month);
  const spec = lay[cutoff][index];
  if (!spec) return null;
  lay[cutoff][index] = { ...spec, amountOverride: null };
  const key = editKey({ cutoff, source: spec.source, label: spec.label });
  const settings = { ...input.settings, monthEdits: (input.settings.monthEdits ?? []).filter((e) => !(e.month === month && editKey(e) === key)) };
  const pay = buildMonthPay(salaryAt(input, month), settings, bonuses, [
    { cutoff: 'first', effectiveMonth: month, lines: lay.first },
    { cutoff: 'second', effectiveMonth: month, lines: lay.second },
  ]);
  return pay[cutoff].lines[index]?.amount ?? null;
}

export type LineTarget =
  | { kind: 'spec'; cutoff: PayCutoff; index: number; shown: Money }
  | { kind: 'allowance'; cutoff: PayCutoff; allowance: Allowance; shown: Money }
  | { kind: 'month'; cutoff: PayCutoff; source: string; label: string; shown: Money; edited: boolean }
  | { kind: 'new'; cutoff: PayCutoff };

/** One payslip line: its amount, the cutoff it is paid in, and for your own lines a name and Remove. A new line also picks Deduction or Earning. */
export function LineSheet({ input, month, bonuses, target, actual = false, onClose, onSaved }: { /** The cutoff is already paid, so changes start as for this month only. */ actual?: boolean; input: SalaryInput; month: YearMonth; bonuses: Bonuses; target: LineTarget; onClose: () => void; onSaved: (message: string) => void }) {
  const c = useTheme();
  const confirm = useConfirm();
  const { problem, busy, run } = useRun(() => onSaved(target.kind === 'new' ? 'Line added.' : 'Saved.'));
  const [err, setErr] = useState<string | null>(null);
  const layout = useMemo(() => layoutAt(input, month), [input, month]);
  const spec = target.kind === 'spec' ? layout[target.cutoff][target.index] : undefined;
  const source = spec?.source;
  const custom = target.kind === 'new' || source === 'custom';
  const tax = source === 'income_tax';
  const computed = useMemo(() => (target.kind === 'spec' && !custom ? computedAmount(input, month, bonuses, target.cutoff, target.index) : null), [input, month, bonuses, target, custom]);
  const [name, setName] = useState(spec?.label ?? '');
  const [amount, setAmount] = useState(target.kind === 'new' ? '' : formatPesos(target.shown, { symbol: false }));
  const [cutoff, setCutoff] = useState<PayCutoff>(target.cutoff);
  const [type, setType] = useState<'deduction' | 'earning'>('deduction');
  const [scope, setScope] = useState<'month' | 'from'>(actual ? 'month' : 'from');
  const [taxed, setTaxed] = useState(false);
  const title = target.kind === 'new' ? 'New line' : target.kind === 'allowance' ? target.allowance.name : target.kind === 'month' ? target.label : (spec?.label ?? 'Line');
  const added = target.kind === 'month' && target.source === 'extra';
  const removeOne = (source: string, label: string) => run(() => removeMonthEdits(supabase, { month, lines: [{ cutoff: target.cutoff, source, label }] }));

  const withLine = (line: { kind: 'earning' | 'deduction'; label: string; amountOverride: Money | null; source: 'custom' }): Layout => {
    const next = layoutAt(input, month);
    if (target.kind === 'spec' && cutoff === target.cutoff) {
      next[cutoff][target.index] = { ...line };
      return next;
    }
    if (target.kind === 'spec') next[target.cutoff].splice(target.index, 1);
    next[cutoff].push({ ...line });
    return next;
  };

  const save = () => {
    setErr(null);
    const typed = amount.trim() === '' ? null : parsePesos(amount.trim());
    if (typed === undefined || (typed !== null && typed < 0)) return setErr('Enter an amount in pesos.');
    if (target.kind === 'month') {
      if (typed === null) return setErr('Enter an amount in pesos.');
      const was = input.settings.monthEdits?.find((e) => e.month === month && e.source === target.source && e.label === target.label && e.cutoff === target.cutoff);
      return void run(() => saveMonthEdits(supabase, { month, edits: [{ cutoff: target.cutoff, source: target.source, label: target.label, amount: typed, kind: was?.kind, taxable: was?.taxable }] }));
    }
    if (target.kind === 'new' && scope === 'month') {
      if (!name.trim()) return setErr('Give the line a name.');
      if (typed === null || typed <= 0) return setErr('Enter an amount above zero.');
      return void run(() => saveMonthEdits(supabase, { month, edits: [{ cutoff, source: 'extra', label: name.trim(), amount: typed, kind: type, taxable: type === 'earning' && taxed }] }));
    }
    if (target.kind === 'allowance' && scope === 'month') {
      if (typed === null) return setErr('Enter an amount in pesos.');
      return void run(() => saveMonthEdits(supabase, { month, edits: [{ cutoff: target.cutoff, source: 'allowance', label: target.allowance.name, amount: typed }] }));
    }
    if (target.kind === 'allowance') {
      if (typed === null || typed <= 0) return setErr('Enter an amount above zero.');
      return void run(async () => {
        if (cutoff !== target.allowance.payslipCutoff) {
          const r = await setAllowance(supabase, target.allowance.id, { cutoff });
          if ('error' in r) return r;
        }
        return typed === target.allowance.amount ? { ok: true as const } : setAllowanceAmount(supabase, target.allowance.id, typed);
      });
    }
    if (custom) {
      if (!name.trim()) return setErr('Give the line a name.');
      if (typed === null || typed <= 0) return setErr('Enter an amount above zero.');
      const kind = target.kind === 'new' ? type : (spec?.kind ?? 'deduction');
      return void run(() => saveFromMonth(supabase, input, month, withLine({ kind, label: name.trim(), amountOverride: money(typed), source: 'custom' })));
    }
    if (target.kind !== 'spec' || !spec) return;
    const override = typed === null || (computed !== null && money(typed) === computed) ? null : money(typed);
    if (cutoff !== target.cutoff) {
      const next = layoutAt(input, month);
      next[target.cutoff].splice(target.index, 1);
      next[cutoff].push({ ...spec, amountOverride: override });
      return void run(() => saveFromMonth(supabase, input, month, next));
    }
    void run(() => saveLineAmountForMonth(supabase, input, month, { cutoff, source: spec.source, label: spec.label }, override, spec.amountOverride ?? null));
  };

  const remove = () =>
    void confirm({ title: `Remove ${name || 'this line'}?`, message: 'It comes off the payslip from this month on.', confirmLabel: 'Remove', danger: true }).then((ok) => {
      if (!ok || target.kind !== 'spec') return;
      const next = layoutAt(input, month);
      next[target.cutoff].splice(target.index, 1);
      void run(() => saveFromMonth(supabase, input, month, next));
    });

  return (
    <Sheet title={title} icon="cash-outline" subtitle={monthLabel(month)} onClose={onClose}>
      {custom ? (
        <Field label="Name">
          <Input value={name} onChangeText={setName} maxLength={60} placeholder="Salary loan" />
        </Field>
      ) : null}
      <Field label="Amount (₱)">
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={tax || computed !== null ? 'computed' : '0.00'} />
      </Field>
      {target.kind === 'new' || target.kind === 'allowance' ? (
        <Field label="Applies">
          <SlideSwitch label="Applies" options={[{ value: 'month', label: 'This month' }, { value: 'from', label: target.kind === 'new' ? 'From now on' : 'Every month' }]} value={scope} onChange={(v) => setScope(v as 'month' | 'from')} />
        </Field>
      ) : null}
      {target.kind === 'new' && scope === 'month' && type === 'earning' ? (
        <Field label="Tax">
          <SlideSwitch label="Tax" options={[{ value: 'no', label: 'Not taxed' }, { value: 'yes', label: 'Taxable' }]} value={taxed ? 'yes' : 'no'} onChange={(v) => setTaxed(v === 'yes')} />
        </Field>
      ) : null}
      {!tax && target.kind !== 'month' ? (
        <Field label="Paid in the">
          <SlideSwitch label="Paid in the" options={CUTOFFS} value={cutoff} onChange={(v) => setCutoff(v as PayCutoff)} />
        </Field>
      ) : null}
      {target.kind === 'new' ? (
        <Field label="Type">
          <SlideSwitch
            label="Type"
            options={[
              { value: 'deduction', label: 'Deduction' },
              { value: 'earning', label: 'Earning' },
            ]}
            value={type}
            onChange={(v) => setType(v as 'deduction' | 'earning')}
          />
        </Field>
      ) : null}
      <Text style={note(c)}>
        {target.kind === 'month' || (scope === 'month' && (target.kind === 'new' || target.kind === 'allowance')) ? 'For this month only.' : tax ? 'Clear the box to go back to the computed amount. This month only.' : custom ? 'Saved from this month on.' : target.kind === 'spec' && cutoff === target.cutoff ? 'A typed amount is for this month only. Clear the box to go back to the computed amount.' : 'Moving it to the other cutoff changes both payslips.'}
      </Text>
      <SaveRow onSave={save} busy={busy} problem={err ?? problem} saveLabel={target.kind === 'new' ? 'Add line' : 'Save'} side={
          target.kind === 'spec' && source === 'custom' ? { label: 'Remove', onPress: remove, danger: true }
          : target.kind === 'month' && (added || target.edited) ? { label: added ? 'Remove' : 'Usual amount', onPress: () => void removeOne(target.source, target.label), danger: added }
          : undefined
        } />
    </Sheet>
  );
}

/** "<Month> settings": the base pay and tax split between the cutoffs, for this month only or from it on. */
export function MonthSettingsSheet({ input, month, onClose, onSaved }: { input: SalaryInput; month: YearMonth; onClose: () => void; onSaved: (message: string) => void }) {
  const c = useTheme();
  const confirm = useConfirm();
  const { problem, busy, run } = useRun(() => onSaved('Month settings saved.'));
  const lay = useMemo(() => layoutAt(input, month), [input, month]);
  const pct = (cut: PayCutoff, src: 'base_share' | 'income_tax') => (lay[cut].find((l) => l.source === src)?.shareBp ?? 5000) / 100;
  const rest = (t: string) => (Number.isFinite(Number(t)) && t.trim() !== '' ? String(Math.round((100 - Number(t)) * 100) / 100) : '');
  const [scope, setScope] = useState<'month' | 'from'>('from');
  const [b1, setB1] = useState(String(pct('first', 'base_share')));
  const [b2, setB2] = useState(String(pct('second', 'base_share')));
  const [t1, setT1] = useState(String(pct('first', 'income_tax')));
  const [err, setErr] = useState<string | null>(null);

  const save = () => {
    const base = Number(b1);
    const taxFirst = Number(t1);
    if (b1.trim() === '' || t1.trim() === '' || !(base >= 0 && base <= 100) || !(taxFirst >= 0 && taxFirst <= 100)) return setErr('Enter percents between 0 and 100.');
    setErr(null);
    const bp = (n: number) => Math.round(n * 100);
    const next = layoutAt(input, month);
    for (const cut of ['first', 'second'] as const) {
      next[cut] = next[cut].map((l) => {
        if (l.source === 'base_share') return { ...l, shareBp: cut === 'first' ? bp(base) : 10_000 - bp(base) };
        if (l.source === 'income_tax') return { ...l, shareBp: cut === 'first' ? bp(taxFirst) : 10_000 - bp(taxFirst) };
        return l;
      });
    }
    void run(() => (scope === 'from' ? saveFromMonth(supabase, input, month, next) : saveLayoutForMonth(supabase, input, month, next)));
  };

  const standard = () =>
    void confirm({ title: 'Reset the layout?', message: `Saved layouts from ${monthLabel(month)} on are removed.`, confirmLabel: 'Reset', danger: true }).then((ok) => {
      if (ok) void run(() => resetTemplates(supabase, month));
    });

  return (
    <Sheet title={`${monthLabel(month)} settings`} icon="settings-outline" subtitle="Applies to this month, or from this month on" onClose={onClose}>
      <SlideSwitch
        label="Applies to"
        options={[
          { value: 'month', label: 'This month only' },
          { value: 'from', label: 'From this month on' },
        ]}
        value={scope}
        onChange={(v) => setScope(v as 'month' | 'from')}
      />
      <Field label="Base pay in 1st cutoff (%)">
        <Input value={b1} onChangeText={(t) => { setB1(t); setB2(rest(t)); }} keyboardType="decimal-pad" />
      </Field>
      <Field label="Base pay in 2nd cutoff (%)">
        <Input value={b2} onChangeText={(t) => { setB2(t); setB1(rest(t)); }} keyboardType="decimal-pad" />
      </Field>
      <Field label="Income tax in 1st cutoff (%)">
        <Input value={t1} onChangeText={setT1} keyboardType="decimal-pad" />
      </Field>
      <Text style={note(c)}>The 2nd cutoff takes the rest of the tax. “From this month on” changes every month after this one. “This month only” leaves the others alone.</Text>
      <SaveRow onSave={save} busy={busy} problem={err ?? problem} side={{ label: 'Standard layout', onPress: standard }} />
    </Sheet>
  );
}

type PlanMode = 'off' | 'percent' | 'amount';

/** The payroll savings plan: none, a percent of basic, or a fixed amount each cutoff, and the fund it counts as saved into. */
export function SavingsPlanSheet({ plan, funds, base, onClose, onSaved }: { plan: { bp: number; amount: number | null; fundId: string | null }; funds: { id: string; name: string }[]; base: number; onClose: () => void; onSaved: (message: string) => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const { problem, busy, run } = useRun(() => onSaved('Savings plan saved.'));
  const [mode, setMode] = useState<PlanMode>(plan.amount != null && plan.amount > 0 ? 'amount' : plan.bp > 0 ? 'percent' : 'off');
  const [percent, setPercent] = useState(plan.bp > 0 ? String(plan.bp / 100) : '');
  const [amount, setAmount] = useState(plan.amount != null && plan.amount > 0 ? (plan.amount / 100).toFixed(2) : '');
  const [fundId, setFundId] = useState<string | null>(plan.fundId);
  const pct = Number(percent);
  const pesos = amount.trim() === '' ? undefined : parsePesos(amount.trim());
  const each =
    mode === 'percent' && Number.isFinite(pct) && pct > 0
      ? savingsPlanPerCutoff({ savingsPlanBp: Math.round(pct * 100), savingsPlanAmount: null }, money(base))
      : mode === 'amount' && pesos !== undefined && pesos > 0
        ? money(pesos)
        : null;
  const options: { value: string | null; label: string }[] = [{ value: null, label: 'No fund (just a payslip deduction)' }, ...funds.map((f) => ({ value: f.id as string | null, label: f.name }))];
  const fundName = funds.find((f) => f.id === fundId)?.name;

  return (
    <Sheet title="Payroll savings plan" icon="create-outline" subtitle="Lowers your take-home; the forecast counts it as saved" onClose={onClose}>
      <SlideSwitch
        label="Savings plan type"
        options={[
          { value: 'off', label: 'None' },
          { value: 'percent', label: '% of basic' },
          { value: 'amount', label: 'Fixed ₱' },
        ]}
        value={mode}
        onChange={(v) => setMode(v as PlanMode)}
      />
      {mode === 'percent' ? (
        <Field label="Percent of basic each cutoff">
          <Input value={percent} onChangeText={setPercent} keyboardType="decimal-pad" placeholder="6" />
        </Field>
      ) : null}
      {mode === 'amount' ? (
        <Field label="Amount taken each cutoff (₱)">
          <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="2,000" />
        </Field>
      ) : null}
      {mode !== 'off' ? (
        <Field label="Counts as saved into">
          <Dropdown<string | null> showLabel={false} label="Counts as saved into" value={fundId} options={options} onChange={setFundId} />
        </Field>
      ) : null}
      {each !== null ? (
        <Text style={{ color: c.ink, fontFamily: fonts.body, fontSize: 14 }}>
          <Text style={{ fontFamily: fonts.bodyBold }}>{peso(each, hide)}</Text> each cutoff, <Text style={{ fontFamily: fonts.bodyBold }}>{peso(money(each * 2), hide)}</Text> a month{fundId ? ` into ${fundName ?? 'that fund'}` : ', with no fund chosen, so the forecast will not count it as saved'}.
        </Text>
      ) : null}
      <SaveRow
        saveLabel="Save savings plan"
        busy={busy}
        problem={problem}
        onSave={() =>
          void run(() =>
            saveSavingsPlan(supabase, {
              mode,
              percentBp: mode === 'percent' && Number.isFinite(pct) ? Math.round(pct * 100) : null,
              amount: mode === 'amount' ? (pesos ?? null) : null,
              fundId: mode === 'off' ? null : fundId,
            }),
          )
        }
      />
    </Sheet>
  );
}

/** One of the other payroll deductions (index -1 adds a new one): name, which cutoff(s), the amounts, and the budget category it shows under. */
export function DeductionSheet({ items, index, groups, onClose, onSaved }: { items: OtherDeductionDraft[]; index: number; groups: { id: string; name: string }[]; onClose: () => void; onSaved: (message: string) => void }) {
  const confirm = useConfirm();
  const { problem, busy, run } = useRun(() => onSaved('Saved.'));
  const [d, setD] = useState<OtherDeductionDraft>(index < 0 ? { label: '', cutoff: 'first', amount: '', amountSecond: '', groupId: '' } : items[index]!);
  const set = (patch: Partial<OtherDeductionDraft>) => setD((x) => ({ ...x, ...patch }));
  const both = d.cutoff === 'both';
  const options = [{ value: '', label: 'No category (listed separately)' }, ...groups.map((g) => ({ value: g.id, label: g.name }))];
  const remove = () =>
    void confirm({ title: `Remove ${d.label || 'this deduction'}?`, message: 'It comes off your payslips.', confirmLabel: 'Remove', danger: true }).then((ok) => {
      if (ok) void run(() => saveOtherDeductions(supabase, { items: items.filter((_, i) => i !== index) }));
    });

  return (
    <Sheet title={index < 0 ? 'New deduction' : d.label || 'Deduction'} icon="create-outline" onClose={onClose}>
      <Field label="Name">
        <Input value={d.label} onChangeText={(t) => set({ label: t })} maxLength={30} placeholder="HMO plan" />
      </Field>
      <Field label="Cutoff">
        <SlideSwitch
          label="Cutoff"
          options={[
            { value: 'first', label: '1st' },
            { value: 'second', label: '2nd' },
            { value: 'both', label: 'Both' },
          ]}
          value={d.cutoff}
          onChange={(v) => set({ cutoff: v as OtherDeductionDraft['cutoff'] })}
        />
      </Field>
      <View style={[s.two, { marginTop: 14 }]}>
        <View style={{ flex: 1 }}>
          <Field label={both ? '1st cutoff (₱)' : 'Amount (₱)'}>
            <Input value={d.amount} onChangeText={(t) => set({ amount: t })} keyboardType="decimal-pad" placeholder="0.00" />
          </Field>
        </View>
        {both ? (
          <View style={{ flex: 1 }}>
            <Field label="2nd cutoff (₱)">
              <Input value={d.amountSecond} onChangeText={(t) => set({ amountSecond: t })} keyboardType="decimal-pad" placeholder="same" />
            </Field>
          </View>
        ) : null}
      </View>
      <Field label="Show under this budget category">
        <Dropdown showLabel={false} label="Budget category" value={d.groupId} options={options} onChange={(v) => set({ groupId: v })} />
      </Field>
      <SaveRow
        busy={busy}
        problem={problem}
        onSave={() => void run(() => saveOtherDeductions(supabase, { items: index < 0 ? [...items, d] : items.map((x, i) => (i === index ? d : x)) }))}
        side={index < 0 ? undefined : { label: 'Remove', onPress: remove, danger: true }}
      />
    </Sheet>
  );
}

const s = StyleSheet.create({
  two: { flexDirection: 'row', gap: 10 },
});
