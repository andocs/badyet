import { useMemo, useState } from 'react';
import { contributionsOnSlips, firstPaidMonth, taxOnSlips } from '@/lib/salary/preview';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppSwitch } from '~/components/AppSwitch';
import { Dropdown } from '~/components/Dropdown';
import { addMonths, type YearMonth } from '@/lib/domain/dates';
import { money, mulBp, parsePesos, sub } from '@/lib/domain/money';
import { buildMonthPay } from '@/lib/engine/payslip';
import type { Allowance, PayCutoff, SalaryEvent } from '@/lib/engine/types';
import type { RaisePayload } from '@/lib/salary/event-input';
import type { PlaceableLine } from '@/lib/salary/load';
import { eventEffect, salaryAt, type SalaryInput } from '@/lib/salary/view';
import { MonthInput } from '~/components/DateInput';
import { SlideSwitch } from '~/components/SlideSwitch';
import { Field, Input, Sheet } from '~/components/Sheet';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { addSalaryEvent } from '~/lib/salaryEvents';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

export type RaiseKind = 'merit' | 'promotion' | 'allowance' | 'adjustment';
const KINDS: [RaiseKind, string][] = [
  ['merit', 'Merit raise'],
  ['promotion', 'Promotion'],
  ['allowance', 'Allowance'],
  ['adjustment', 'One-off'],
];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (m: YearMonth) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const STEPS = ['What happened', 'The numbers', 'The extra', 'Check the tax', 'Save'];

interface Alloc {
  lineId: string;
  mode: 'amount' | 'percent';
  value: string;
}

/**
 * Add a raise, promotion, allowance or one-off in five steps, in a sheet. The numbers are worked out here by the same engine the
 * web uses; the shared validator checks them again before anything is saved.
 */
export function RaiseWizard({
  input, thisMonth, placeable, initialKind, onClose, onSaved,
}: {
  input: SalaryInput;
  thisMonth: YearMonth;
  placeable: PlaceableLine[];
  initialKind: RaiseKind | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const c = useTheme();
  const { hide } = useHide();
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<RaiseKind>(initialKind ?? 'merit');
  const [status, setStatus] = useState<'confirmed' | 'expected'>(initialKind === 'allowance' ? 'confirmed' : 'confirmed');
  const [month, setMonth] = useState<YearMonth>(addMonths(thisMonth, 1));
  const [mode, setMode] = useState<'pct' | 'amt'>('pct');
  const [pct, setPct] = useState('3.5');
  const [newBase, setNewBase] = useState('');
  const [title, setTitle] = useState('');
  const [grade, setGrade] = useState('');
  const [alName, setAlName] = useState('');
  const [alAmount, setAlAmount] = useState('');
  const [alFreq, setAlFreq] = useState<'monthly' | 'yearly'>('monthly');
  const [alMonth, setAlMonth] = useState(6);
  const [alCutoff, setAlCutoff] = useState<PayCutoff>('second');
  const [taxable, setTaxable] = useState(false);
  const [adj, setAdj] = useState('');
  const [allocs, setAllocs] = useState<Alloc[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(() => {
    const pctNum = Number(pct);
    const base = parsePesos(newBase);
    const alAmt = parsePesos(alAmount);
    const adjAmt = parsePesos(adj);
    return {
      pctBp: Number.isFinite(pctNum) && pctNum > 0 && pctNum <= 1000 ? Math.round(pctNum * 100) : null,
      base: base !== undefined && base > 0 ? base : null,
      alAmt: alAmt !== undefined && alAmt > 0 ? alAmt : null,
      adjAmt: adjAmt !== undefined && adjAmt !== 0 ? adjAmt : null,
    };
  }, [pct, newBase, alAmount, adj]);

  const numbersOk =
    kind === 'merit' ? (mode === 'pct' ? parsed.pctBp !== null : parsed.base !== null) : kind === 'promotion' ? parsed.base !== null : kind === 'allowance' ? parsed.alAmt !== null && alName.trim() !== '' : parsed.adjAmt !== null;

  const after = useMemo<SalaryInput | null>(() => {
    if (!numbersOk) return null;
    const base = { id: 'new', effectiveMonth: month, status } as const;
    let event: SalaryEvent;
    let allowances: Allowance[] = [...input.allowances];
    if (kind === 'merit') event = { ...base, kind: 'merit', pctBp: mode === 'pct' ? parsed.pctBp : null, newBase: mode === 'amt' ? parsed.base : null };
    else if (kind === 'promotion') event = { ...base, kind: 'promotion', newBase: parsed.base };
    else if (kind === 'allowance') {
      allowances = [...allowances, { id: 'new-al', payslipCutoff: alCutoff, name: alName.trim(), amount: parsed.alAmt!, frequency: alFreq, payMonth: alFreq === 'yearly' ? alMonth : null, taxable, startsOn: month, endsOn: null }];
      event = { ...base, kind: 'allowance', allowanceId: 'new-al' };
    } else event = { ...base, kind: 'adjustment', oneOffAmount: parsed.adjAmt, oneOffTaxable: taxable };
    return { ...input, events: [...input.events, event], allowances };
  }, [numbersOk, input, month, status, kind, mode, parsed, alCutoff, alName, alFreq, alMonth, taxable]);

  const view = useMemo(() => {
    if (!after) return null;
    // The month it is first paid: a yearly allowance waits for its pay month.
    const paidIn = firstPaidMonth(month, kind === 'allowance' && alFreq === 'yearly' ? alMonth : null);
    const pay = (i: SalaryInput) => buildMonthPay(salaryAt(i, paidIn), i.settings, [], i.templates);
    return { b: pay(input), a: pay(after), paidIn, effect: eventEffect(input, after, month) };
  }, [after, input, month, kind, alFreq, alMonth]);

  const monthly = kind !== 'adjustment' && !(kind === 'allowance' && alFreq === 'yearly');
  const change = view ? view.a.takeHome - view.b.takeHome : 0;
  const extra = view && monthly ? money(Math.max(0, change)) : money(0);
  const startsOn = input.events.find((e) => e.kind === 'start')?.effectiveMonth;
  const beforeStart = (kind === 'merit' || kind === 'promotion') && !!startsOn && month < startsOn;
  const canPlace = monthly && month > thisMonth;
  const lineOf = (id: string) => placeable.find((l) => l.id === id);
  const placed = allocs.reduce((t, a) => {
    const v = Number(a.value);
    if (!Number.isFinite(v) || v < 0) return t;
    return t + (a.mode === 'percent' ? mulBp(extra, Math.round(v * 100)) : Math.round(v * 100));
  }, 0);
  const left = sub(extra, money(placed));
  const overPlaced = left < -50;
  const available = placeable.filter((l) => !allocs.some((a) => a.lineId === l.id));

  function payload(): RaisePayload {
    return {
      kind,
      status,
      month,
      pctBp: kind === 'merit' && mode === 'pct' ? (parsed.pctBp ?? undefined) : undefined,
      newBase: (kind === 'merit' && mode === 'amt') || kind === 'promotion' ? (parsed.base ?? undefined) : undefined,
      title: kind === 'promotion' ? title : undefined,
      grade: kind === 'promotion' ? grade : undefined,
      allowance: kind === 'allowance' ? { name: alName.trim(), amount: parsed.alAmt ?? 0, frequency: alFreq, payMonth: alFreq === 'yearly' ? alMonth : undefined, cutoff: alCutoff, taxable } : undefined,
      adjustment: kind === 'adjustment' ? { amount: parsed.adjAmt ?? 0, taxable } : undefined,
      allocations: canPlace
        ? allocs.flatMap((a): RaisePayload['allocations'] => {
            const v = Number(a.value);
            const line = lineOf(a.lineId);
            if (!line || !Number.isFinite(v) || v <= 0) return [];
            return a.mode === 'percent' ? [{ lineId: a.lineId, mode: 'percent' as const, pctBp: Math.round(v * 100) }] : [{ lineId: a.lineId, mode: 'amount' as const, amount: Math.round((v * 100) / line.cutoffs) }];
          })
        : [],
    };
  }

  async function save() {
    setBusy(true);
    setProblem(null);
    const r = await addSalaryEvent(supabase, payload());
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved();
  }

  const muted = { color: c.muted, fontFamily: fonts.body, fontSize: 13 } as const;
  const bold = { color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 } as const;
  const canNext = step === 1 ? numbersOk : true;

  return (
    <Sheet
      full
      title="Raise or promotion"
      icon="cash-outline"
      subtitle="Add a raise, allowance or one-off to your pay."
      onClose={onClose}
      footer={
        <View style={{ gap: 10 }}>
        {problem ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
        <View style={s.two}>
          <Pressable onPress={step === 0 ? onClose : () => setStep(step - 1)} accessibilityRole="button" style={[s.btn, { flex: 1, backgroundColor: c.soft }]}>
            <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{step === 0 ? 'Cancel' : 'Back'}</Text>
          </Pressable>
          {step === 2 ? (
            <Pressable onPress={() => { setAllocs([]); setStep(3); }} accessibilityRole="button" style={[s.btn, { backgroundColor: c.soft }]}>
              <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>Skip</Text>
            </Pressable>
          ) : null}
          {step < 4 ? (
            <Pressable onPress={() => setStep(step + 1)} disabled={!canNext} accessibilityRole="button" style={[s.btn, { flex: 1, backgroundColor: c.accent, opacity: canNext ? 1 : 0.5 }]}>
              <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>Next</Text>
            </Pressable>
          ) : (
            <Pressable onPress={save} disabled={busy || !numbersOk || overPlaced} accessibilityRole="button" style={[s.btn, { flex: 1, backgroundColor: c.accent, opacity: busy || !numbersOk || overPlaced ? 0.5 : 1 }]}>
              <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>{busy ? 'Saving…' : 'Save event'}</Text>
            </Pressable>
          )}
        </View>
        </View>
      }
    >
      <View style={s.steps}>
        {STEPS.map((x, i) => (
          <View key={x} style={[s.stepBar, { backgroundColor: i <= step ? c.accent : c.line }]} />
        ))}
      </View>
      <Text style={muted}>
        Step {step + 1} of {STEPS.length}: {STEPS[step]}
      </Text>

      {step === 0 ? (
        <>
          <Field label="What changed at work?">
            <Dropdown<string> showLabel={false} label="What changed at work?" options={KINDS.map(([value, l]) => ({ value, label: l }))} value={kind} onChange={(v) => { setKind(v as RaiseKind); if (v !== 'allowance' && status === 'expected' && month <= thisMonth) setMonth(addMonths(thisMonth, 1)); }} />
          </Field>
          <Field label="How sure is it?">
            <SlideSwitch label="How sure is it?" options={[{ value: 'confirmed', label: 'It has happened' }, { value: 'expected', label: 'I am expecting it' }]} value={status} onChange={(v) => { setStatus(v as 'confirmed' | 'expected'); if (v === 'expected' && kind !== 'allowance' && month <= thisMonth) setMonth(addMonths(thisMonth, 1)); }} />
          </Field>
        </>
      ) : null}

      {step === 1 ? (
        <>
          {kind === 'merit' ? (
            <SlideSwitch label="How the raise is given" options={[{ value: 'pct', label: 'A percent' }, { value: 'amt', label: 'A new base' }]} value={mode} onChange={(v) => setMode(v as 'pct' | 'amt')} />
          ) : null}
          {kind === 'merit' && mode === 'pct' ? (
            <Field label="Raise %">
              <Input value={pct} onChangeText={setPct} keyboardType="decimal-pad" />
            </Field>
          ) : null}
          {(kind === 'merit' && mode === 'amt') || kind === 'promotion' ? (
            <Field label="New base per month (₱)">
              <Input value={newBase} onChangeText={setNewBase} keyboardType="decimal-pad" placeholder="80,000" />
            </Field>
          ) : null}
          {kind === 'promotion' ? (
            <>
              <Field label="New title">
                <Input value={title} onChangeText={setTitle} maxLength={60} />
              </Field>
              <Field label="Grade">
                <Input value={grade} onChangeText={setGrade} maxLength={30} />
              </Field>
            </>
          ) : null}
          {kind === 'allowance' ? (
            <>
              <Field label="Name">
                <Input value={alName} onChangeText={setAlName} maxLength={60} placeholder="Transport allowance" />
              </Field>
              <Field label="Amount (₱)">
                <Input value={alAmount} onChangeText={setAlAmount} keyboardType="decimal-pad" />
              </Field>
              <Field label="How often">
                <SlideSwitch label="How often" options={[{ value: 'monthly', label: 'Every month' }, { value: 'yearly', label: 'Once a year' }]} value={alFreq} onChange={(v) => setAlFreq(v as 'monthly' | 'yearly')} />
              </Field>
              {alFreq === 'yearly' ? (
                <Field label="Month it lands">
                  <Dropdown showLabel={false} label="Month it lands" value={String(alMonth)} options={MON.map((m, i) => ({ value: String(i + 1), label: m }))} onChange={(v) => setAlMonth(Number(v))} />
                </Field>
              ) : null}
              <Field label="Lands in the">
                <SlideSwitch label="Lands in the" options={[{ value: 'first', label: '1st cutoff' }, { value: 'second', label: '2nd cutoff' }]} value={alCutoff} onChange={(v) => setAlCutoff(v as PayCutoff)} />
              </Field>
            </>
          ) : null}
          {kind === 'adjustment' ? (
            <Field label="Amount (₱, negative for a deduction)">
              <Input value={adj} onChangeText={setAdj} keyboardType="numbers-and-punctuation" placeholder="5,000" />
            </Field>
          ) : null}
          <Field label={kind === 'allowance' ? 'Started or starts in' : 'Effective month'}>
            <MonthInput
              label={kind === 'allowance' ? 'Started or starts in' : 'Effective month'}
              value={month}
              onChange={(v) => {
                if (!/^\d{4}-\d{2}$/.test(v)) return;
                // An expected change is still ahead; something that has happened (or an allowance) may be in the past.
                const first = addMonths(thisMonth, 1);
                setMonth(kind !== 'allowance' && status === 'expected' && v < first ? first : (v as YearMonth));
              }}
            />
          </Field>
          {kind === 'allowance' || kind === 'adjustment' ? (
            <View style={s.between}>
              <Text style={bold}>Payroll taxes it</Text>
              <AppSwitch value={taxable} onValueChange={setTaxable} label="Payroll taxes it" />
            </View>
          ) : null}
        </>
      ) : null}

      {step === 2 ? (
        !view || !canPlace || extra <= 0 ? (
          <Text style={muted}>{monthly && month <= thisMonth ? 'Already started, so it is part of your take-home.' : 'Nothing monthly to place.'}</Text>
        ) : (
          <>
            <View style={s.between}>
              <Text style={muted}>New take-home each month</Text>
              <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 20 }}>{peso(extra, hide)}</Text>
            </View>
            {allocs.map((a, i) => {
              const line = lineOf(a.lineId)!;
              const v = Number(a.value);
              return (
                <View key={a.lineId} style={{ gap: 6 }}>
                  <View style={s.between}>
                    <Text style={bold}>{line.name}</Text>
                    <Pressable onPress={() => setAllocs((x) => x.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel={`Remove ${line.name}`} hitSlop={8}>
                      <Text style={{ color: c.muted, fontSize: 20 }}>×</Text>
                    </Pressable>
                  </View>
                  <SlideSwitch label={`${line.name} given as`} options={[{ value: 'amount', label: '₱ amount' }, { value: 'percent', label: '% of extra' }]} value={a.mode} onChange={(v) => setAllocs((x) => x.map((r, j) => (j === i ? { ...r, mode: v as Alloc['mode'] } : r)))} />
                  <Input value={a.value} onChangeText={(t) => setAllocs((x) => x.map((r, j) => (j === i ? { ...r, value: t } : r)))} keyboardType="decimal-pad" accessibilityLabel={`${line.name} amount`} />
                  {a.mode === 'percent' && Number.isFinite(v) ? <Text style={muted}>{peso(mulBp(extra, Math.round(v * 100)), hide)} a month</Text> : null}
                </View>
              );
            })}
            <View style={s.between}>
              <Text style={{ color: overPlaced ? c.err : c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{overPlaced ? 'Over by' : 'Left to Whatever is left'}</Text>
              <Text style={{ color: overPlaced ? c.err : c.accentText, fontFamily: fonts.bodyBold, fontSize: 14 }}>{peso(money(Math.abs(left)), hide)}</Text>
            </View>
            {available.length > 0 ? (
              <Field label="Add a budget line">
                <Dropdown<string | null> showLabel={false} label="Add a budget line" placeholder="Pick a line" value={null} options={available.map((l) => ({ value: l.id, label: l.name }))} onChange={(id) => id && setAllocs((x) => [...x, { lineId: id, mode: 'amount', value: String(Math.max(0, Math.round(left / 100))) }])} />
              </Field>
            ) : null}
          </>
        )
      ) : null}

      {step === 3 ? (
        view ? (
          <View style={{ gap: 8 }}>
            {kind === 'adjustment' ? (
              <Text style={muted}>A one-off is taxed on top of your regular year{taxable ? '' : ' (you marked it as not taxed)'}. Your payroll may withhold differently.</Text>
            ) : (
              <Text style={bold}>
                In {label(view.paidIn)}, income tax {taxOnSlips(view.a) >= taxOnSlips(view.b) ? 'goes up' : 'goes down'} {peso(money(Math.abs(taxOnSlips(view.a) - taxOnSlips(view.b))), hide)}, to {peso(taxOnSlips(view.a), hide)}.
              </Text>
            )}
            <Text style={muted}>
              {contributionsOnSlips(view.a).map((x) => `${x.label} ${peso(x.amount, hide)}`).join(' · ')} that month.
            </Text>
          </View>
        ) : (
          <Text style={muted}>Fill in the details first.</Text>
        )
      ) : null}

      {step === 4 ? (
        <View style={{ gap: 8 }}>
          <View style={s.between}>
            <Text style={bold}>
              {KINDS.find((k) => k[0] === kind)![1]}
              {status === 'expected' ? ' (expected)' : ''}
            </Text>
            <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 14 }}>{label(month)}</Text>
          </View>
          {view ? (
            <Text style={muted}>
              {peso(money(change), hide)} {monthly ? 'a month' : kind === 'adjustment' ? 'once' : 'once a year'} (1st cutoff {peso(money(view.a.first.takeHome - view.b.first.takeHome), hide)}, 2nd {peso(money(view.a.second.takeHome - view.b.second.takeHome), hide)}).
              {kind === 'adjustment' ? '' : ` Over five years from ${label(month)}: ${peso(view.effect.total, hide)}.`}
            </Text>
          ) : null}
          {beforeStart ? <Text style={muted}>This is before your starting salary ({label(startsOn!)}), so it does not change any payslip.</Text> : null}
          {overPlaced ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>The budget top-ups are more than the extra take-home. Go back and lower them.</Text> : null}
        </View>
      ) : null}

    </Sheet>
  );
}

const s = StyleSheet.create({
  steps: { flexDirection: 'row', gap: 6 },
  stepBar: { flex: 1, height: 4, borderRadius: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  two: { flexDirection: 'row', gap: 10 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
