import { useState } from 'react';
import { Text } from 'react-native';
import { formatPesos, money, parsePesos, type Money } from '@/lib/domain/money';
import type { PayslipLineSpec } from '@/lib/engine/payslip';
import type { PayCutoff } from '@/lib/engine/types';
import { SaveRow } from '~/components/SaveRow';
import { Field, Input, Sheet } from '~/components/Sheet';
import { SlideSwitch } from '~/components/SlideSwitch';
import { fonts, useTheme } from '~/lib/theme';

export type LineTarget =
  /** A line on the layout (tax, a contribution, your own). */
  | { kind: 'spec'; cutoff: PayCutoff; index: number; spec: PayslipLineSpec; shown: Money }
  /** A line the layout does not hold (basic pay's amount, allowances, bonuses): a typed amount is for this month. */
  | { kind: 'month'; cutoff: PayCutoff; source: string; label: string; shown: Money; edited: boolean; allowanceId?: string }
  | { kind: 'new'; cutoff: PayCutoff };

export interface LineResult {
  /** Typed amount in centavos; null goes back to the computed one. */
  amount: number | null;
  name: string;
  type: 'deduction' | 'earning';
  taxable: boolean;
  /** The cutoff it is paid in, if you moved it. */
  cutoff: PayCutoff;
}

const MOVABLE = new Set(['sss', 'philhealth', 'pagibig', 'penboost', 'custom']);
const CUTOFFS = [
  { value: 'first', label: '1st cutoff' },
  { value: 'second', label: '2nd cutoff' },
];

/** One payslip line. Nothing is saved here: the change waits on the payslip until "Save payslip". */
export function PayslipLineSheet({ target, sub, actual, onClose, onDone, onRemove }: {
  target: LineTarget;
  sub: string;
  /** The payslip is already paid: its lines are corrected, not moved or removed. */
  actual: boolean;
  onClose: () => void;
  onDone: (result: LineResult) => void;
  /** Takes the line off, or its one-month change back. */
  onRemove?: () => void;
}) {
  const c = useTheme();
  const spec = target.kind === 'spec' ? target.spec : undefined;
  const custom = target.kind === 'new' || spec?.source === 'custom';
  const [name, setName] = useState(spec?.label ?? '');
  const [amount, setAmount] = useState(target.kind === 'new' ? '' : formatPesos(target.shown, { symbol: false }));
  const [type, setType] = useState<'deduction' | 'earning'>('deduction');
  const [taxed, setTaxed] = useState(false);
  const [cutoff, setCutoff] = useState<PayCutoff>(target.cutoff);
  const [problem, setProblem] = useState<string | null>(null);
  const movable = !actual && ((spec !== undefined && MOVABLE.has(spec.source)) || (target.kind === 'month' && !!target.allowanceId));
  const removable = target.kind === 'spec' ? spec?.source === 'custom' && !actual : target.kind === 'month' && (target.edited || target.source === 'extra');
  const title = target.kind === 'new' ? 'New line' : target.kind === 'month' ? target.label : (spec?.label ?? 'Line');

  const done = () => {
    setProblem(null);
    const typed = amount.trim() === '' ? null : parsePesos(amount.trim());
    if (typed === undefined || (typed !== null && typed < 0)) return setProblem('Enter an amount in pesos.');
    if (custom && !name.trim()) return setProblem('Give the line a name.');
    if ((custom || target.kind === 'month') && (typed === null || (custom && typed <= 0))) return setProblem('Enter an amount above zero.');
    onDone({ amount: typed === null ? null : money(typed), name: name.trim(), type, taxable: type === 'earning' && taxed, cutoff });
  };

  return (
    <Sheet title={title} icon="cash-outline" subtitle={sub} onClose={onClose}>
      {target.kind === 'new' ? (
        <Field label="Type">
          <SlideSwitch label="Type" options={[{ value: 'deduction', label: 'Deduction' }, { value: 'earning', label: 'Earning' }]} value={type} onChange={(v) => setType(v as 'deduction' | 'earning')} />
        </Field>
      ) : null}
      {target.kind === 'new' && type === 'earning' ? (
        <Field label="Tax">
          <SlideSwitch label="Tax" options={[{ value: 'no', label: 'Not taxed' }, { value: 'yes', label: 'Taxable' }]} value={taxed ? 'yes' : 'no'} onChange={(v) => setTaxed(v === 'yes')} />
        </Field>
      ) : null}
      {custom ? (
        <Field label="Name">
          <Input value={name} onChangeText={setName} maxLength={60} placeholder="Salary loan" />
        </Field>
      ) : null}
      <Field label="Amount (₱)">
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
      </Field>
      {movable ? (
        <Field label="Paid in the">
          <SlideSwitch label="Paid in the" options={CUTOFFS} value={cutoff} onChange={(v) => setCutoff(v as PayCutoff)} />
        </Field>
      ) : null}
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>
        {target.kind === 'new' ? 'It is saved when you press Save payslip.' : spec?.source === 'income_tax' ? 'Clear the box to go back to the computed amount. Save it with Save payslip.' : 'Save it with Save payslip.'}
      </Text>
      <SaveRow
        onSave={done}
        busy={false}
        problem={problem}
        saveLabel={target.kind === 'new' ? 'Add line' : 'Done'}
        side={removable && onRemove ? { label: target.kind === 'month' && target.source !== 'extra' ? 'Usual amount' : 'Remove', onPress: onRemove, danger: !(target.kind === 'month' && target.source !== 'extra') } : undefined}
      />
    </Sheet>
  );
}
