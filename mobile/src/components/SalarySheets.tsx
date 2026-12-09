import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppSwitch } from '~/components/AppSwitch';
import { useConfirm } from '~/components/Confirm';
import { MonthInput } from '~/components/DateInput';
import { SaveRow } from '~/components/SaveRow';
import { Field, Input, Sheet } from '~/components/Sheet';
import { SlideSwitch } from '~/components/SlideSwitch';
import { formatPesos, money, parsePesos } from '@/lib/domain/money';
import type { Allowance, PayCutoff, SalaryEvent } from '@/lib/engine/types';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { setAllowanceAmount, setEventMonth } from '~/lib/payslipSave';
import { deleteAllowance, deleteEvent, confirmEvent, setAllowance } from '~/lib/salaryWrite';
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

/** One allowance: amount, which payslip it lands on, taxed or not. Save on the left, Delete on its right. */
export function AllowanceSheet({ a, onClose, onSaved }: { a: Allowance; onClose: () => void; onSaved: () => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const confirm = useConfirm();
  const [amount, setAmount] = useState(formatPesos(a.amount, { symbol: false }));
  const [cutoff, setCutoff] = useState<PayCutoff>(a.payslipCutoff);
  const [taxable, setTaxable] = useState(a.taxable);
  const [err, setErr] = useState<string | null>(null);
  const { problem, busy, run } = useRun(onSaved);
  const save = () => {
    const v = parsePesos(amount.trim());
    if (v === undefined || v <= 0) return setErr('Enter an amount above zero.');
    setErr(null);
    void run(async () => {
      const r = await setAllowance(supabase, a.id, { cutoff, taxable });
      if ('error' in r) return r;
      return money(v) === a.amount ? r : setAllowanceAmount(supabase, a.id, v);
    });
  };
  const remove = () =>
    void confirm({ title: `Remove ${a.name}?`, message: 'It stops adding to your pay.', confirmLabel: 'Remove', danger: true }).then((ok) => {
      if (ok) void run(() => deleteAllowance(supabase, a.id));
    });
  return (
    <Sheet title={a.name} icon="cash-outline" subtitle="Which payslip it lands on, and tax." onClose={onClose}>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>
        {peso(a.amount, hide)} · {a.frequency === 'monthly' ? 'every month' : `once a year, in ${MON[(a.payMonth ?? 1) - 1]}`} · from {label(a.startsOn)}
        {a.endsOn ? ` to ${label(a.endsOn)}` : ''}
      </Text>
      <Field label="Amount (₱)">
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      </Field>
      <Field label="Paid in the">
        <SlideSwitch
          label="Paid in the"
          options={[
            { value: 'first', label: '1st cutoff' },
            { value: 'second', label: '2nd cutoff' },
          ]}
          value={cutoff}
          onChange={(v) => setCutoff(v as PayCutoff)}
        />
      </Field>
      <View style={s.between}>
        <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>Payroll taxes it</Text>
        <AppSwitch value={taxable} onValueChange={setTaxable} label="Payroll taxes it" />
      </View>
      <SaveRow onSave={save} busy={busy} problem={err ?? problem} side={{ label: 'Delete', onPress: remove, danger: true }} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
