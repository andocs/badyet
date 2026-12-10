import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { addMonths, isoDate, type YearMonth } from '@/lib/domain/dates';
import { money, parsePesos } from '@/lib/domain/money';
import { planBonuses } from '@/lib/engine/bonus';
import { applyYearTax, buildMonthPay, savingsPlanPerCutoff, taxBreakdown, type PayslipLineSpec } from '@/lib/engine/payslip';
import { backdatedStart, yearTax } from '@/lib/engine/projection';
import { isActual } from '@/lib/pay/status';
import { todayManila } from '@/lib/plans/validate';
import { YearTaxCard } from '~/components/YearTaxCard';
import type { Allowance, PayCutoff, PayslipEdit } from '@/lib/engine/types';
import { MAX_OTHER_DEDUCTIONS, otherDeductionDrafts, type OtherDeductionDraft } from '@/lib/pay/other-deduction';
import { TAX_ROWS } from '@/lib/pay/tax-table';
import { salaryAt, type SalaryInput } from '@/lib/salary/view';
import { LinearGradient } from 'expo-linear-gradient';
import { BudgetMonthBar, BudgetMonthSheet } from '~/components/BudgetMonthSheet';
import { PayslipLineSheet, type LineResult, type LineTarget } from '~/components/PayslipLineSheet';
import { fromSave, isDirty, monthSave } from '@/lib/pay/builder-save';
import { changedKeys, editKey, removeMonthEdits, saveMonthEdits, strandedEdits, type BuilderLayout, type EditChange } from '@/lib/pay/month-edits';
import { setAllowance } from '~/lib/salaryWrite';
import { supabase } from '~/lib/supabase';
import { DeductionSheet, monthLabel, SavingsPlanSheet } from '~/components/PayslipSheets';
import { SlideSwitch } from '~/components/SlideSwitch';
import { Amount, Card, Label } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { layoutAt, saveFromMonth, type Layout } from '~/lib/payslipSave';
import { peso } from '~/lib/money';
import { fonts, useTheme } from '~/lib/theme';

type Open = { k: 'line'; target: LineTarget } | { k: 'month' } | { k: 'plan' } | { k: 'ded'; index: number };

const NECESSARY = new Set(['income_tax', 'sss', 'philhealth', 'pagibig', 'penboost']);
const CUT = { first: '1st', second: '2nd' } as const;
const whole = (m: number) => `₱${Math.round(m / 100).toLocaleString('en-PH')}`;

/** A pill like the web's: the cutoff, or Both. */
function Pill({ text }: { text: string }) {
  const c = useTheme();
  return (
    <View style={[s.pill, { backgroundColor: c.tint }]}>
      <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 12 }}>{text}</Text>
    </View>
  );
}

function Tile({ name, children }: { name: string; children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={[s.tile, { backgroundColor: c.soft }]}>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 11 }}>{name}</Text>
      {children}
    </View>
  );
}

function Small({ label, onPress, icon }: { label: string; onPress: () => void; icon?: keyof typeof Ionicons.glyphMap }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[s.small, { backgroundColor: c.soft }]}>
      {icon ? <Ionicons name={icon} size={14} color={c.ink} /> : null}
      <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

/** One payslip line: name and a small note on the left, the amount on the right. It has a chevron only when tapping it opens a sheet. */
function Line({ name, note, sign, amount, onPress }: { name: string; note: string; sign: string; amount: number; onPress?: () => void }) {
  const c = useTheme();
  const body = (
    <>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{name}</Text>
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 11 }}>{note}</Text>
      </View>
      <View style={s.end}>
        <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{sign}</Text>
        <Amount value={money(amount)} style={{ fontSize: 14 }} />
        {onPress ? <Ionicons name="chevron-forward" size={14} color={c.muted} /> : null}
      </View>
    </>
  );
  const style = [s.line, { borderTopColor: c.line }];
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={name} style={style}>
      {body}
    </Pressable>
  ) : (
    <View style={style}>{body}</View>
  );
}

/** The payslip builder: pick a month, see both cutoffs' payslips built from your layout, and change lines, settings, the savings plan and other deductions through sheets. */
export function PayslipBuilder({ input: given, thisMonth, paydays, funds, groups, onSaved, startMonth, startCut = 'first', onBackToPay }: { startMonth?: YearMonth; startCut?: PayCutoff; onBackToPay?: () => void; input: SalaryInput; thisMonth: YearMonth; paydays: { first: number; second: number }; funds: { id: string; name: string }[]; groups: { id: string; name: string }[]; onSaved: (message: string) => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const [month, setMonth] = useState<YearMonth>(startMonth || thisMonth);
  const [cut, setCut] = useState<PayCutoff>(startCut);
  const year = Number(month.slice(0, 4));
  const input = useMemo(() => ({ ...given, events: backdatedStart(given.events, year) }), [given, year]);
  const today = isoDate(todayManila());
  const actual = isActual(month, cut, today, paydays);
  const [open, setOpen] = useState<Open | null>(null);
  const [taxOpen, setTaxOpen] = useState(false);

  const salary = useMemo(() => salaryAt(input, month), [input, month]);
  const bonuses = useMemo(() => planBonuses(input.bonusRules, input.bonusInstances, (m) => salaryAt(input, m), input.settings, input.assumptions, [month], input.templates), [input, month]);
  const saved = useMemo(() => layoutAt(input, month), [input, month]);
  // null = the cutoff is as saved.
  const [draft, setDraft] = useState<Record<PayCutoff, PayslipLineSpec[] | null>>({ first: null, second: null });
  const [pending, setPending] = useState<EditChange[]>([]);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const specs: Layout = useMemo(() => ({ first: draft.first ?? saved.first, second: draft.second ?? saved.second }), [draft, saved]);
  const settings = useMemo(() => {
    const changed = changedKeys(saved as BuilderLayout, specs as BuilderLayout);
    const waiting: PayslipEdit[] = pending.map((p) => ({ ...p, month, amount: p.amount === null ? null : money(p.amount) }));
    const replaced = new Set(waiting.map((e) => `${e.month}|${editKey(e)}`));
    return { ...input.settings, monthEdits: [...(input.settings.monthEdits ?? []).filter((e) => !changed.has(editKey(e)) && !replaced.has(`${e.month}|${editKey(e)}`)), ...waiting] };
  }, [input.settings, saved, specs, pending, month]);
  const tax = useMemo(() => yearTax({ ...input, settings }, year), [input, settings, year]);
  const pay = useMemo(() => {
    const templates = [{ cutoff: 'first' as const, effectiveMonth: month, lines: specs.first }, { cutoff: 'second' as const, effectiveMonth: month, lines: specs.second }];
    const worked = buildMonthPay(salary, settings, bonuses, templates);
    return month.endsWith('-12') ? applyYearTax(worked, tax.difference) : worked;
  }, [salary, settings, bonuses, specs, month, tax]);
  const dirty = isDirty(saved as BuilderLayout, specs as BuilderLayout, pending, cut);
  const goMonth = (m: YearMonth) => {
    setMonth(m);
    setDraft({ first: null, second: null });
    setPending([]);
    setProblem(null);
    setMenu(false);
  };
  const working = useMemo(
    () => (['first', 'second'] as const).map((k) => {
      const taxable = k === 'first' ? pay.taxableFirst : pay.taxableSecond;
      return { cutoff: k, taxable, ...taxBreakdown(TAX_ROWS, money(Number(taxable) * 24)) };
    }),
    [pay],
  );
  const total = (kind: 'earning' | 'deduction') => money([...pay.first.lines, ...pay.second.lines].filter((l) => l.kind === kind).reduce((t, l) => t + Number(l.amount), 0));

  const slip = pay[cut];
  const rows = slip.lines.map((line, i) => {
    const spec = specs[cut][i];
    const allowance: Allowance | undefined = line.source === 'allowance' ? salary.allowances.find((a) => a.allowance.name === line.label && a.allowance.payslipCutoff === cut)?.allowance : undefined;
    return { i, line, spec, allowance };
  });
  type Row = (typeof rows)[number];

  const noteOf = ({ line, spec, allowance }: Row): string => {
    if (spec?.source === 'base_share') return `${(spec.shareBp ?? 5000) / 100}% of ${peso(salary.base, hide)}`;
    if (spec?.source === 'income_tax') return "on this cutoff's own taxable pay";
    if (spec?.source === 'custom') return spec.taxable ? 'your line · taxable' : 'your line';
    if (spec) {
      if (spec.amountOverride != null) return 'your own value, not from your salary';
      const basis: Record<string, string> = { sss: 'SSS table, regular SS', penboost: 'SSS table, MPF', pagibig: '2% of your salary, up to ₱10,000', philhealth: '2.5% of your base pay' };
      return basis[spec.source] ?? 'from your payroll settings';
    }
    if (allowance) return `${allowance.frequency === 'yearly' ? 'once a year' : 'every month'} · from Recurring allowances`;
    if (line.source === 'de_minimis') return 'tax-free · from Bonuses';
    if (line.source === 'bonus_free') return 'non-taxable · from Bonuses';
    if (line.source === 'bonus') return line.taxablePart ? `${peso(line.taxablePart, hide)} taxable (over the ₱90,000 cap) · tax is in Income tax` : 'tax-free within the ₱90,000 cap · from Bonuses';
    if (line.source === 'savings_plan') return 'payroll savings plan';
    if (line.source === 'extra') return 'added for this month';
    if (line.source === 'year_tax') return "from the year's payslips";
    return 'your payroll setting';
  };
  const renderRow = (r: Row) => {
    const sign = r.line.kind === 'deduction' ? '−' : '';
    let target: LineTarget | null = null;
    if (r.spec && r.spec.source !== 'base_share') target = { kind: 'spec', cutoff: cut, index: r.i, spec: r.spec, shown: r.line.amount };
    // Every other line can still take a different amount for this month.
    else if (r.line.source !== 'year_tax') target = { kind: 'month', cutoff: r.line.editedFrom ?? cut, source: r.spec ? 'base_share' : r.line.source, label: r.line.label, shown: r.line.amount, edited: !!r.line.edited, allowanceId: r.allowance?.id };
    const t = target;
    return <Line key={`${cut}-${r.i}`} name={r.line.label} note={noteOf(r)} sign={sign} amount={Number(r.line.amount)} onPress={t ? () => setOpen({ k: 'line', target: t }) : undefined} />;
  };
  const earn = rows.filter((r) => r.line.kind === 'earning');
  const necessary = rows.filter((r) => r.line.kind === 'deduction' && NECESSARY.has(r.line.source));
  const others = rows.filter((r) => r.line.kind === 'deduction' && !NECESSARY.has(r.line.source));

  const plan = { bp: input.settings.savingsPlanBp, amount: input.settings.savingsPlanAmount ?? null, fundId: input.settings.savingsPlanFundId ?? null };
  const planMode = plan.amount != null && plan.amount > 0 ? 'Fixed ₱' : plan.bp > 0 ? '% of basic' : 'None';
  const each = savingsPlanPerCutoff(input.settings, salary.base);
  const deds = otherDeductionDrafts(input.settings);
  const dedTotal = (d: OtherDeductionDraft) => {
    const a = parsePesos(d.amount.trim() || '0') ?? 0;
    const b = d.cutoff === 'both' && d.amountSecond.trim() !== '' ? (parsePesos(d.amountSecond.trim()) ?? 0) : a;
    return money((d.cutoff === 'second' ? 0 : a) + (d.cutoff === 'first' ? 0 : b));
  };
  const closeSaved = (message: string) => {
    setOpen(null);
    onSaved(message);
  };
  const setLines = (cutoff: PayCutoff, lines: PayslipLineSpec[]) => setDraft((d) => ({ ...d, [cutoff]: lines }));
  const setOne = (change: EditChange) => setPending((p) => [...p.filter((x) => editKey(x) !== editKey(change)), change]);

  const done = async (target: LineTarget, r: LineResult) => {
    setOpen(null);
    setProblem(null);
    if (target.kind === 'new') {
      setLines(target.cutoff, [...specs[target.cutoff], { kind: r.type, label: r.name, source: 'custom', amountOverride: money(r.amount ?? 0), ...(r.taxable ? { taxable: true } : {}) }]);
    } else if (target.kind === 'spec') {
      const { spec } = target;
      // The computed amount typed back unchanged stays computed.
      const amount = r.amount === null || (spec.source !== 'custom' && spec.amountOverride == null && r.amount === target.shown) ? null : money(r.amount);
      const next = { ...spec, label: spec.source === 'custom' ? r.name : spec.label, amountOverride: amount };
      if (r.cutoff !== target.cutoff) {
        const other = r.cutoff;
        setDraft((d) => ({ ...d, [target.cutoff]: specs[target.cutoff].filter((_, i) => i !== target.index), [other]: [...specs[other], next] }));
      } else setLines(target.cutoff, specs[target.cutoff].map((l, i) => (i === target.index ? next : l)));
    } else {
      if (target.allowanceId && r.cutoff !== target.cutoff) {
        const moved = await setAllowance(supabase, target.allowanceId, { cutoff: r.cutoff });
        if ('error' in moved) return setProblem(moved.error);
        onSaved('Allowance moved.');
      }
      if (r.amount !== null && r.amount !== target.shown) {
        const was = settings.monthEdits.find((e) => e.month === month && e.cutoff === target.cutoff && e.source === target.source && e.label === target.label);
        setOne({ cutoff: target.cutoff, source: target.source as EditChange['source'], label: target.label, amount: r.amount, kind: was?.kind, taxable: was?.taxable });
      }
    }
  };

  const removeLine = async (target: LineTarget) => {
    setOpen(null);
    if (target.kind === 'spec') return setLines(target.cutoff, specs[target.cutoff].filter((_, i) => i !== target.index));
    if (target.kind !== 'month') return;
    const key = editKey(target);
    if (pending.some((p) => editKey(p) === key)) return setPending((p) => p.filter((x) => editKey(x) !== key));
    const r = await removeMonthEdits(supabase, { month, lines: [{ cutoff: target.cutoff, source: target.source, label: target.label }] });
    if ('error' in r) return setProblem(r.error);
    onSaved('Back to your usual amount for this month.');
  };

  const finish = (message: string) => {
    setBusy(false);
    onSaved(message);
    onBackToPay?.();
  };
  const fail = (message: string) => {
    setBusy(false);
    setProblem(message);
  };

  /** This payslip's changes, for this month only. */
  const saveMonth = async () => {
    setMenu(false);
    const r = monthSave(saved as BuilderLayout, specs as BuilderLayout, pending, cut);
    if ('error' in r) return setProblem(r.error);
    setBusy(true);
    setProblem(null);
    const changed = new Set([...changedKeys(saved as BuilderLayout, specs as BuilderLayout)].filter((k) => k.startsWith(`${cut}|`)));
    const left = strandedEdits(input.settings.monthEdits ?? [], month, saved as BuilderLayout, changed);
    if (left.length > 0) {
      const gone = await removeMonthEdits(supabase, { month, lines: left.map((e) => ({ cutoff: e.cutoff, source: e.source, label: e.label })) });
      if ('error' in gone) return fail(gone.error);
    }
    const done = await saveMonthEdits(supabase, { month, edits: r.edits });
    if ('error' in done) return fail(done.error);
    setDraft((d) => ({ ...d, [cut]: null }));
    setPending((p) => p.filter((x) => x.cutoff !== cut));
    finish('Saved for this month only.');
  };

  /** This payslip's layout, from this month on. */
  const saveFrom = async () => {
    setMenu(false);
    setBusy(true);
    setProblem(null);
    const { layout, moved } = fromSave(saved as BuilderLayout, specs as BuilderLayout, cut);
    const mine = (x: EditChange) => moved || x.cutoff === cut;
    const waiting = pending.filter(mine);
    if (waiting.length > 0) {
      const r = await saveMonthEdits(supabase, { month, edits: waiting });
      if ('error' in r) return fail(r.error);
    }
    const r = await saveFromMonth(supabase, input, month, layout as Layout);
    if ('error' in r) return fail(r.error);
    setPending((p) => p.filter((x) => !mine(x)));
    setDraft((d) => (moved ? { first: null, second: null } : { ...d, [cut]: null }));
    finish('Saved from this month on.');
  };
  const h2 = { color: c.ink, fontFamily: fonts.display, fontSize: 16 } as const;

  return (
    <>
      {onBackToPay ? (
        <Pressable onPress={onBackToPay} accessibilityRole="button" style={[s.add, { backgroundColor: c.accent }]}>
          <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 14 }}>Back to confirm pay</Text>
        </Pressable>
      ) : null}
      <BudgetMonthBar label={monthLabel(month)} onPrev={() => goMonth(addMonths(month, -1))} onNext={() => goMonth(addMonths(month, 1))} onOpen={() => setOpen({ k: 'month' })} />
      <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 18, padding: 18, gap: 4 }}>
        <Text style={{ color: '#bfe9dc', fontFamily: fonts.bodyBold, fontSize: 12 }}>MONTHLY TOTAL</Text>
        <Amount value={pay.takeHome} style={{ color: '#fff', fontFamily: fonts.display, fontSize: 34, lineHeight: 40 }} fit />
      </LinearGradient>

      <SlideSwitch
        label="Cutoff"
        options={[
          { value: 'first', label: '1st cutoff' },
          { value: 'second', label: '2nd cutoff' },
        ]}
        value={cut}
        onChange={(v) => {
          setCut(v as PayCutoff);
          setMenu(false);
          setProblem(null);
        }}
      />

      <Card>
        <View style={s.between}>
          <View style={[s.end, { flex: 1, minWidth: 0 }]}>
            <Pill text={CUT[cut]} />
            <View style={{ flexShrink: 1 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 17 }}>{CUT[cut]} cutoff</Text>
              <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 11 }}>Day {paydays[cut]} · {actual ? 'Actual' : 'Planned'}</Text>
            </View>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 11 }}>Take-home pay</Text>
            <Amount value={slip.takeHome} style={{ color: c.accentText, fontFamily: fonts.display, fontSize: 18 }} />
          </View>
        </View>
        <Label>Earnings</Label>
        {earn.map(renderRow)}
        <Label>Necessary deductions</Label>
        {necessary.map(renderRow)}
        {others.length > 0 ? <Label>Other deductions</Label> : null}
        {others.map(renderRow)}
        {problem ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 13 }}>{problem}</Text> : null}
        {menu ? (
          <View style={{ alignSelf: 'flex-end', borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.soft }}>
            {([['Save for this month only', `Only the ${monthLabel(month)} ${CUT[cut]} cutoff changes.`, saveMonth], ['Save from this month on', `The ${CUT[cut]} cutoff uses this from ${monthLabel(month)} onward.`, saveFrom]] as const).map(([title, hint, run], i) => (
              <Pressable key={title} onPress={() => void run()} accessibilityRole="menuitem" style={{ minHeight: 48, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}>
                <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{title}</Text>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{hint}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <Pressable onPress={() => setOpen({ k: 'line', target: { kind: 'new', cutoff: cut } })} accessibilityRole="button" style={[s.add, { backgroundColor: c.soft }]}>
            <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>+ Add line</Text>
          </Pressable>
          <Pressable onPress={() => (actual ? void saveMonth() : setMenu((m) => !m))} disabled={!dirty || busy} accessibilityRole="button" accessibilityState={{ disabled: !dirty || busy, expanded: actual ? undefined : menu }} style={[s.add, { backgroundColor: c.accent, opacity: !dirty || busy ? 0.45 : 1 }]}>
            <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 14 }}>{busy ? 'Saving…' : actual ? 'Save payslip' : 'Save payslip ▾'}</Text>
          </Pressable>
        </View>
      </Card>

      <YearTaxCard tax={tax} today={today} paydays={paydays} onMonth={goMonth} />

      <Card>
        <Text style={h2}>Summary</Text>
        <View style={s.between}>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>Total earnings</Text>
          <Amount value={total('earning')} />
        </View>
        <View style={s.between}>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>Total deductions</Text>
          <Amount value={total('deduction')} />
        </View>
        <View style={s.between}>
          <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 13 }}>Take-home pay</Text>
          <Amount value={pay.takeHome} style={{ color: c.accentText }} />
        </View>
      </Card>

      <Card>
        <Pressable onPress={() => setTaxOpen(!taxOpen)} accessibilityRole="button" accessibilityState={{ expanded: taxOpen }} style={s.between}>
          <Text style={h2}>Income tax working</Text>
          <Ionicons name={taxOpen ? 'chevron-up' : 'chevron-down'} size={16} color={c.muted} />
        </Pressable>
        {taxOpen ? (
          <View style={{ gap: 12 }}>
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Each cutoff is taxed on its own pay: taxable pay × 24, then the year&apos;s tax ÷ 24.</Text>
            {working.map((w) => (
              <View key={w.cutoff} style={{ gap: 4 }}>
                <View style={s.between}>
                  <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 13, flex: 1 }}>
                    {CUT[w.cutoff]} cutoff: taxable pay {peso(w.taxable, hide)} × 24
                  </Text>
                  <Amount value={money(Number(w.taxable) * 24)} style={{ fontSize: 13 }} />
                </View>
                <View style={s.tr}>
                  {['Bracket', 'Amount in it', 'Rate', 'Tax'].map((h, k) => (
                    <Text key={h} style={[k === 0 ? s.c0 : s.c1, { color: c.muted, fontFamily: fonts.bodyBold, fontSize: 11, textAlign: k === 0 ? 'left' : 'right' }]}>{h}</Text>
                  ))}
                </View>
                {w.steps.map((st) => {
                  const zero = st.amountIn === 0;
                  const tone = { color: zero ? c.muted : c.ink, fontFamily: st.hit ? fonts.bodyBold : fonts.body, fontSize: 11 };
                  return (
                    <View key={st.lower} style={[s.tr, { borderTopColor: c.line, borderTopWidth: 1, paddingTop: 4 }]}>
                      <Text style={[s.c0, tone]}>{whole(Number(st.lower))} to {st.upper === null ? 'and above' : whole(Number(st.upper))}</Text>
                      <Text style={[s.c1, tone, { textAlign: 'right' }]}>{zero ? '—' : peso(st.amountIn, hide)}</Text>
                      <Text style={[s.c1, tone, { textAlign: 'right' }]}>{st.rateBp / 100}%</Text>
                      <Text style={[s.c1, tone, { textAlign: 'right' }]}>{zero ? '—' : peso(st.tax, hide)}</Text>
                    </View>
                  );
                })}
                <View style={s.between}>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12, flex: 1 }}>Tax for the year ÷ 24 = withheld this cutoff</Text>
                  <Amount value={w.cutoff === 'first' ? pay.taxFirst : pay.taxSecond} style={{ fontSize: 13 }} />
                </View>
              </View>
            ))}
            {pay.oneTimeTaxable > 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>The 2nd cutoff also carries tax on {peso(pay.oneTimeTaxable, hide)} of one-time taxable pay, at the marginal rate.</Text> : null}
            <View style={s.between}>
              <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Withheld this month</Text>
              <Amount value={pay.tax} style={{ fontSize: 13 }} />
            </View>
          </View>
        ) : null}
      </Card>

      <Card>
        <View style={s.between}>
          <View style={{ flex: 1 }}>
            <Text style={h2}>Payroll savings plan</Text>
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Money your employer takes from each payslip into savings.</Text>
          </View>
          <Small label="Edit" icon="create-outline" onPress={() => setOpen({ k: 'plan' })} />
        </View>
        <View style={s.tiles}>
          <Tile name="Plan">
            <Text style={[s.tv, { color: c.ink }]}>{planMode}</Text>
          </Tile>
          <Tile name="Each cutoff">
            <Amount value={each} />
          </Tile>
          <Tile name="A month">
            <Amount value={money(Number(each) * 2)} />
          </Tile>
          <Tile name="Counts as saved into">
            <Text style={[s.tv, { color: c.ink }]}>{funds.find((f) => f.id === plan.fundId)?.name ?? 'No fund'}</Text>
          </Tile>
        </View>
      </Card>

      <Card>
        <View style={s.between}>
          <Text style={h2}>Other payroll deductions</Text>
          {deds.length < MAX_OTHER_DEDUCTIONS ? <Small label="+ Add" onPress={() => setOpen({ k: 'ded', index: -1 })} /> : null}
        </View>
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Something your employer takes that is not tax, SSS, PhilHealth or Pag-IBIG. Tap one to change it.</Text>
        {deds.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>None yet.</Text> : null}
        {deds.map((d, i) => (
          <Pressable key={i} onPress={() => setOpen({ k: 'ded', index: i })} accessibilityRole="button" accessibilityLabel={d.label || 'Other deduction'} style={[s.line, { borderTopColor: c.line, alignItems: 'center' }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{d.label || 'Other deduction'}</Text>
              <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{groups.find((g) => g.id === d.groupId)?.name ?? 'No category'}</Text>
            </View>
            <Pill text={d.cutoff === 'both' ? 'Both' : CUT[d.cutoff]} />
            <Amount value={dedTotal(d)} />
            <Ionicons name="chevron-forward" size={14} color={c.muted} />
          </Pressable>
        ))}
      </Card>

      {open?.k === 'line' ? (
        <PayslipLineSheet
          target={open.target}
          sub={`${CUT[open.target.cutoff]} cutoff · ${monthLabel(month)}`}
          actual={actual}
          onClose={() => setOpen(null)}
          onDone={(r) => void done(open.target, r)}
          onRemove={() => void removeLine(open.target)}
        />
      ) : null}
      {open?.k === 'month' ? <BudgetMonthSheet value={month} onPick={(m) => { goMonth(m as YearMonth); setOpen(null); }} onClose={() => setOpen(null)} /> : null}
      {open?.k === 'plan' ? <SavingsPlanSheet plan={plan} funds={funds} base={Number(salary.base)} onClose={() => setOpen(null)} onSaved={closeSaved} /> : null}
      {open?.k === 'ded' ? <DeductionSheet items={deds} index={open.index} groups={groups} onClose={() => setOpen(null)} onSaved={closeSaved} /> : null}
    </>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  end: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  monthRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  gear: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingTop: 10, borderTopWidth: 1, minHeight: 48 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  add: { alignSelf: 'flex-start', minHeight: 44, borderRadius: 999, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  small: { minHeight: 36, borderRadius: 999, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '48.5%', borderRadius: 10, padding: 10, gap: 2 },
  tv: { fontFamily: fonts.bodyBold, fontSize: 15 },
  tr: { flexDirection: 'row', gap: 6 },
  c0: { flex: 1.5 },
  c1: { flex: 1 },
});
