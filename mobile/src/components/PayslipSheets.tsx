import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { money, parsePesos } from '@/lib/domain/money';
import { planBonuses } from '@/lib/engine/bonus';
import { savingsPlanPerCutoff } from '@/lib/engine/payslip';
import { saveOtherDeductions, type OtherDeductionDraft } from '@/lib/pay/other-deduction';
import { saveSavingsPlan } from '@/lib/pay/savings-plan';
import { useConfirm } from '~/components/Confirm';
import { Dropdown } from '~/components/Dropdown';
import { SaveRow } from '~/components/SaveRow';
import { useRun } from '~/components/SalarySheets';
import { Field, Input, Sheet } from '~/components/Sheet';
import { SlideSwitch } from '~/components/SlideSwitch';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (m: string) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
export type Bonuses = ReturnType<typeof planBonuses>;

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
