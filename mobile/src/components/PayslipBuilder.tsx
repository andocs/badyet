import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { YearMonth } from '@/lib/domain/dates';
import { money, parsePesos } from '@/lib/domain/money';
import { planBonuses } from '@/lib/engine/bonus';
import { applyYearTax, buildMonthPay, savingsPlanPerCutoff, taxBreakdown } from '@/lib/engine/payslip';
import { backdatedStart, yearTax } from '@/lib/engine/projection';
import { isoDate } from '@/lib/domain/dates';
import { isActual } from '@/lib/pay/status';
import { todayManila } from '@/lib/plans/validate';
import { YearTaxCard } from '~/components/YearTaxCard';
import type { Allowance, PayCutoff } from '@/lib/engine/types';
import { MAX_OTHER_DEDUCTIONS, otherDeductionDrafts, type OtherDeductionDraft } from '@/lib/pay/other-deduction';
import { TAX_ROWS } from '@/lib/pay/tax-table';
import { salaryAt, type SalaryInput } from '@/lib/salary/view';
import { MonthInput } from '~/components/DateInput';
import { DeductionSheet, LineSheet, MonthSettingsSheet, SavingsPlanSheet, type LineTarget } from '~/components/PayslipSheets';
import { Field } from '~/components/Sheet';
import { SlideSwitch } from '~/components/SlideSwitch';
import { Amount, Card, Label } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { layoutAt } from '~/lib/payslipSave';
import { peso } from '~/lib/money';
import { fonts, useTheme } from '~/lib/theme';

type Open = { k: 'line'; target: LineTarget } | { k: 'settings' } | { k: 'plan' } | { k: 'ded'; index: number };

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
  const tax = useMemo(() => yearTax(input, year), [input, year]);
  const [open, setOpen] = useState<Open | null>(null);
  const [taxOpen, setTaxOpen] = useState(false);

  const salary = useMemo(() => salaryAt(input, month), [input, month]);
  const bonuses = useMemo(() => planBonuses(input.bonusRules, input.bonusInstances, (m) => salaryAt(input, m), input.settings, input.assumptions, [month], input.templates), [input, month]);
  const pay = useMemo(() => {
    const worked = buildMonthPay(salary, input.settings, bonuses, input.templates);
    return month.endsWith('-12') ? applyYearTax(worked, tax.difference) : worked;
  }, [salary, input.settings, bonuses, input.templates, month, tax]);
  const specs = useMemo(() => layoutAt(input, month), [input, month]);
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
    if (spec?.source === 'custom') return 'your line';
    if (spec) {
      if (spec.amountOverride != null) return 'your own value, not from your salary';
      const basis: Record<string, string> = { sss: 'SSS table, regular SS', penboost: 'SSS table, MPF', pagibig: '2% of your salary, up to ₱10,000', philhealth: '2.5% of your base pay' };
      return basis[spec.source] ?? 'from your payroll settings';
    }
    if (allowance) return `${allowance.frequency === 'yearly' ? 'once a year' : 'every month'} · from Recurring allowances`;
    if (line.source === 'de_minimis') return 'tax-free · from Bonuses';
    if (line.source === 'bonus') return 'from Bonuses · its tax is in Income tax';
    if (line.source === 'savings_plan') return 'payroll savings plan';
    if (line.source === 'extra') return 'added for this month';
    if (line.source === 'year_tax') return "from the year's payslips";
    return 'your payroll setting';
  };
  const renderRow = (r: Row) => {
    const sign = r.line.kind === 'deduction' ? '−' : '';
    let target: LineTarget | null = null;
    if (r.allowance) target = { kind: 'allowance', cutoff: cut, allowance: r.allowance, shown: r.line.amount };
    else if (r.spec && r.spec.source !== 'base_share') target = { kind: 'spec', cutoff: cut, index: r.i, shown: r.line.amount };
    // Every other line can still take a different amount for this month.
    else if (r.line.source !== 'year_tax') target = { kind: 'month', cutoff: r.line.editedFrom ?? cut, source: r.line.source, label: r.line.label, shown: r.line.amount, edited: !!r.line.edited };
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
  const saved = (message: string) => {
    setOpen(null);
    onSaved(message);
  };
  const h2 = { color: c.ink, fontFamily: fonts.display, fontSize: 16 } as const;

  return (
    <>
      {onBackToPay ? (
        <Pressable onPress={onBackToPay} accessibilityRole="button" style={[s.add, { backgroundColor: c.accent }]}>
          <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 14 }}>Back to confirm pay</Text>
        </Pressable>
      ) : null}
      <Card>
        <View style={s.monthRow}>
          <View style={{ flex: 1 }}>
            <Field label="Month">
              <MonthInput label="Month" value={month} onChange={(v) => v && setMonth(v as YearMonth)} />
            </Field>
          </View>
          <Pressable onPress={() => setOpen({ k: 'settings' })} accessibilityRole="button" accessibilityLabel="Month settings" style={[s.gear, { backgroundColor: c.soft }]}>
            <Ionicons name="settings-outline" size={20} color={c.ink} />
          </Pressable>
        </View>
        <View style={s.between}>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Monthly total</Text>
          <Amount value={pay.takeHome} style={{ color: c.accentText, fontFamily: fonts.display, fontSize: 22 }} />
        </View>
      </Card>

      <SlideSwitch
        label="Cutoff"
        options={[
          { value: 'first', label: '1st cutoff' },
          { value: 'second', label: '2nd cutoff' },
        ]}
        value={cut}
        onChange={(v) => setCut(v as PayCutoff)}
      />

      <Card>
        <View style={s.between}>
          <View style={s.end}>
            <Pill text={CUT[cut]} />
            <View>
              <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 17 }}>{CUT[cut]} cutoff</Text>
              <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 11 }}>Paid on day {paydays[cut]} · {actual ? 'Actual' : 'Planned'}</Text>
            </View>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 11 }}>Take-home pay</Text>
            <Amount value={slip.takeHome} style={{ color: c.accentText, fontFamily: fonts.display, fontSize: 20 }} />
          </View>
        </View>
        <Label>Earnings</Label>
        {earn.map(renderRow)}
        <Label>Necessary deductions</Label>
        {necessary.map(renderRow)}
        {others.length > 0 ? <Label>Other deductions</Label> : null}
        {others.map(renderRow)}
        <Pressable onPress={() => setOpen({ k: 'line', target: { kind: 'new', cutoff: cut } })} accessibilityRole="button" style={[s.add, { backgroundColor: c.accent }]}>
          <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 14 }}>+ Add a line</Text>
        </Pressable>
      </Card>

      <YearTaxCard tax={tax} today={today} paydays={paydays} onMonth={setMonth} />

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

      {open?.k === 'line' ? <LineSheet actual={actual} input={input} month={month} bonuses={bonuses} target={open.target} onClose={() => setOpen(null)} onSaved={saved} /> : null}
      {open?.k === 'settings' ? <MonthSettingsSheet input={input} month={month} onClose={() => setOpen(null)} onSaved={saved} /> : null}
      {open?.k === 'plan' ? <SavingsPlanSheet plan={plan} funds={funds} base={Number(salary.base)} onClose={() => setOpen(null)} onSaved={saved} /> : null}
      {open?.k === 'ded' ? <DeductionSheet items={deds} index={open.index} groups={groups} onClose={() => setOpen(null)} onSaved={saved} /> : null}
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
