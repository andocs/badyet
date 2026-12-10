import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useConfirm } from '~/components/Confirm';
import { MonthInput } from '~/components/DateInput';
import { SaveRow } from '~/components/SaveRow';
import { Field, Input, Sheet } from '~/components/Sheet';
import { Dropdown } from '~/components/Dropdown';
import { updateAllowance } from '@/lib/salary/allowance';
import { SlideSwitch } from '~/components/SlideSwitch';
import { formatPesos, money, parsePesos } from '@/lib/domain/money';
import type { Allowance, PayCutoff, SalaryEvent } from '@/lib/engine/types';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { setEventMonth } from '~/lib/payslipSave';
import { deleteAllowance, deleteEvent, confirmEvent } from '~/lib/salaryWrite';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

type Result = { ok: true } | { error: string };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KIND: Record<string, string> = { start: 'Start', merit: 'Merit raise', promotion: 'Promotion', allowance: 'Allowance', adjustment: 'One-off adjustment' };
const label = (m: string) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

export function useRun(onSaved: () => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<Result>) => {
    setBusy(true);
    setProblem(null);
    const r = await fn();
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved();
  };
  return { problem, busy, run };
}

function Button({ label: text, onPress, tone = 'soft' }: { label: string; onPress: () => void; tone?: 'soft' | 'accent' }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[s.btn, { backgroundColor: tone === 'accent' ? c.accent : c.soft }]}>
      <Text style={{ color: tone === 'accent' ? c.onAccent : c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{text}</Text>
    </Pressable>
  );
}

/** One event: what it did, its month (a picker), confirm (when expected) or remove (anything but the start). */
export function EventSheet({ e, delta, onClose, onSaved }: { e: SalaryEvent; delta: number | null; onClose: () => void; onSaved: () => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const confirm = useConfirm();
  const { problem, busy, run } = useRun(onSaved);
  const [month, setMonth] = useState<string>(e.effectiveMonth);
  const what =
    e.kind === 'merit' && e.pctBp != null
      ? `+${e.pctBp / 100}%${e.newBase != null ? `, base ${peso(e.newBase, hide)}` : ''}`
      : e.newBase != null
        ? `Base ${peso(e.newBase, hide)} a month`
        : e.kind === 'adjustment' && e.oneOffAmount != null
          ? `${peso(e.oneOffAmount, hide)} once${e.oneOffTaxable ? ', taxed' : ''}`
          : '';
  const remove = () =>
    void confirm({ title: 'Remove this event?', message: 'Its top-ups on the budget go with it.', confirmLabel: 'Remove', danger: true }).then((ok) => {
      if (ok) void run(() => deleteEvent(supabase, e.id));
    });
  return (
    <Sheet title={`${KIND[e.kind] ?? e.kind} · ${label(e.effectiveMonth)}`} icon="cash-outline" subtitle="A change to your pay." onClose={onClose}>
      {what ? <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{what}</Text> : null}
      {delta !== null ? <Text style={{ color: delta >= 0 ? c.accentText : c.err, fontFamily: fonts.bodyBold, fontSize: 15 }}>{peso(money(delta), hide)} a month</Text> : null}
      {e.status === 'expected' ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>Expected, not confirmed yet.</Text> : null}
      <Field label="Month">
        <MonthInput label="Month" value={month} onChange={setMonth} />
      </Field>
      {e.status === 'expected' ? <Button label={busy ? 'Saving…' : 'Confirm it happened'} onPress={() => void run(() => confirmEvent(supabase, e.id))} /> : null}
      {e.kind !== 'start' ? (
        <SaveRow
          busy={busy}
          problem={problem}
          onSave={() => void run(async () => (month === e.effectiveMonth ? { ok: true as const } : setEventMonth(supabase, e.id, month)))}
          side={{ label: 'Remove', onPress: remove, danger: true }}
        />
      ) : null}
    </Sheet>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Everything about one recurring allowance, as on the web, and removing it. */
export function AllowanceSheet({ a, onClose, onSaved }: { a: Allowance; onClose: () => void; onSaved: () => void }) {
  const c = useTheme();
  const confirm = useConfirm();
  const [name, setName] = useState(a.name);
  const [amount, setAmount] = useState(formatPesos(a.amount, { symbol: false }));
  const [frequency, setFrequency] = useState(a.frequency);
  const [payMonth, setPayMonth] = useState(a.payMonth ?? 6);
  const [startsOn, setStartsOn] = useState<string>(a.startsOn);
  const [endsOn, setEndsOn] = useState<string>(a.endsOn ?? '');
  const [cutoff, setCutoff] = useState<PayCutoff>(a.payslipCutoff);
  const [taxable, setTaxable] = useState(a.taxable);
  const [err, setErr] = useState<string | null>(null);
  const { problem, busy, run } = useRun(onSaved);
  const save = () => {
    const v = parsePesos(amount.trim());
    if (v === undefined) return setErr('Enter an amount in pesos.');
    setErr(null);
    void run(() => updateAllowance(supabase, a.id, { name, amount: v, frequency, payMonth: frequency === 'yearly' ? payMonth : null, startsOn, endsOn: endsOn || null, cutoff, taxable }));
  };
  const remove = () =>
    void confirm({ title: `Remove ${a.name}?`, message: 'It leaves your payslips and the timeline.', confirmLabel: 'Remove', danger: true }).then((ok) => {
      if (ok) void run(() => deleteAllowance(supabase, a.id));
    });
  return (
    <Sheet title={a.name} icon="cash-outline" subtitle="Recurring allowance" onClose={onClose}>
      <Field label="Name">
        <Input value={name} onChangeText={setName} maxLength={60} />
      </Field>
      <Field label="Amount (₱)">
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      </Field>
      <Field label="How often">
        <SlideSwitch label="How often" options={[{ value: 'monthly', label: 'Every month' }, { value: 'yearly', label: 'Once a year' }]} value={frequency} onChange={(v) => setFrequency(v as 'monthly' | 'yearly')} />
      </Field>
      {frequency === 'yearly' ? (
        <Field label="In the month of">
          <Dropdown showLabel={false} label="In the month of" value={String(payMonth)} options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} onChange={(v) => setPayMonth(Number(v))} />
        </Field>
      ) : null}
      <Field label="Starts">
        <MonthInput label="Starts" value={startsOn} onChange={(v) => v && setStartsOn(v)} />
      </Field>
      <Field label="Ends">
        <MonthInput label="Ends" value={endsOn} onChange={setEndsOn} clearable placeholder="No end" />
      </Field>
      <Field label="Paid in the">
        <SlideSwitch label="Paid in the" options={[{ value: 'first', label: '1st cutoff' }, { value: 'second', label: '2nd cutoff' }]} value={cutoff} onChange={(v) => setCutoff(v as PayCutoff)} />
      </Field>
      <Field label="Tax">
        <SlideSwitch label="Tax" options={[{ value: 'no', label: 'Not taxed' }, { value: 'yes', label: 'Taxable' }]} value={taxable ? 'yes' : 'no'} onChange={(v) => setTaxable(v === 'yes')} />
      </Field>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>Changing an allowance also changes the payslips already paid since it started.</Text>
      <SaveRow onSave={save} busy={busy} problem={err ?? problem} side={{ label: 'Remove', onPress: remove, danger: true }} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
