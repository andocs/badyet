import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppSwitch } from '~/components/AppSwitch';
import Svg, { Circle, G, Text as SvgText } from 'react-native-svg';
import { cycleInfo, daysBetween, ordinal, payProgress, periodOptions, type BillingPeriod } from '@/lib/cards/billing';
import type { Card } from '@/lib/cards/load';
import { DEFAULT_WARN_PCT, DUE_SOON } from '@/lib/cards/reminders';
import { parseCardSettings, saveCardSettings } from '@/lib/cards/save';
import { isoDate } from '@/lib/domain/dates';
import { money, parsePesos } from '@/lib/domain/money';
import { shortDate } from '@/lib/now/format';
import { todayManila } from '@/lib/plans/validate';
import { DateInput } from '~/components/DateInput';
import { Field, Input, Sheet, SheetActions } from '~/components/Sheet';
import { SlideSwitch } from '~/components/SlideSwitch';
import { Stepper } from '~/components/Stepper';
import { Amount, Bar, Chip } from '~/components/ui';
import { BudgetMonthBar, BudgetMonthSheet } from '~/components/BudgetMonthSheet';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

const SLICE_COLORS = ['#4A7FE8', '#C08A12', '#12987A', '#64748B'];

/** One statement at a time: what it was, every payment toward it, and what was charged. */
export function CardBilling({ card, onEdit, onPay }: { card: Card; onEdit: () => void; onPay: () => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const [end, setEnd] = useState<string | null>(null);
  const p = card.periods.find((x) => x.end === end) ?? card.periods[1] ?? card.periods[0];
  const text = { color: c.muted, fontFamily: fonts.body, fontSize: 13 } as const;
  const heading = { color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 } as const;
  const box = [s.box, { borderColor: c.line }];

  const today = isoDate(todayManila());
  const last = card.periods[1];
  const dueIn = last && last.remaining > 0 && last.dueOn ? daysBetween(today, last.dueOn) : null;
  const used = card.limit ? Math.floor((card.owed * 100) / card.limit) : null;

  const actions = (
    <View style={s.two}>
      <Pressable onPress={onPay} accessibilityRole="button" style={[s.btn, { backgroundColor: c.accent }]}>
        <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>Record payment</Text>
      </Pressable>
      <Pressable onPress={onEdit} accessibilityRole="button" style={[s.btn, { backgroundColor: c.soft }]}>
        <Text style={heading}>Card settings</Text>
      </Pressable>
    </View>
  );

  const usage =
    used === null ? null : (
      <View style={{ gap: 4 }}>
        <Bar fraction={used / 100} color={c.accent} />
        <Text style={text}>
          {used}% of {peso(money(card.limit!), hide)} · {peso(money(Math.max(0, card.limit! - card.owed)), hide)} left
          {dueIn !== null && dueIn < 0 ? ' · overdue' : ''}
        </Text>
      </View>
    );

  if (!p) {
    return (
      <View style={{ gap: 10 }}>
        {usage}
        <Text style={text}>Add the statement day and due day in Card settings to see billing periods and reminders.</Text>
        {actions}
      </View>
    );
  }

  const { percent, segments } = payProgress(p);
  const stat = (label: string, value: number, color: string) => (
    <View style={[s.stat, { backgroundColor: c.soft }]}>
      <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 11 }}>{label.toUpperCase()}</Text>
      <Amount value={money(value)} fit style={{ fontFamily: fonts.display, fontSize: 15, color }} />
    </View>
  );
  const step = (key: string, title: string, sub: string, dot: string, amount?: number) => (
    <View key={key} style={s.step}>
      <View style={[s.dot, { backgroundColor: dot }]} />
      <View style={{ flex: 1 }}>
        <Text style={[heading, { fontSize: 14 }]}>{title}</Text>
        <Text style={[text, { fontSize: 12 }]}>{sub}</Text>
      </View>
      {amount === undefined ? null : <Amount value={money(amount)} style={{ fontSize: 14 }} />}
    </View>
  );
  return (
    <View style={{ gap: 10 }}>
      {usage}
      <StatementPicker periods={card.periods} value={p.end} onChange={setEnd} />
      <View style={box}>
        <View style={s.two}>
          {stat(p.open ? 'Charged' : 'Statement', p.open ? p.spent : p.statement, c.ink)}
          {stat(`Paid (${p.payments.length})`, p.paid, c.accentText)}
          {stat(p.open ? 'Owed now' : 'To pay', p.remaining, p.remaining > 0 ? c.gold : c.ink)}
        </View>
        <View style={[s.paybar, { backgroundColor: c.soft }]} accessible accessibilityLabel={`${percent} percent paid in ${p.payments.length} payments`}>
          {segments.map((w, i) => (
            <View key={i} style={{ width: `${w}%`, height: 12, backgroundColor: c.accent, borderRightWidth: 2, borderRightColor: c.surface }} />
          ))}
        </View>
        <Text style={text}>
          {percent}% paid{p.dueOn ? ` · due ${shortDate(p.dueOn)}` : ''}
        </Text>
      </View>
      <View style={box}>
        <Text style={heading}>{p.open ? 'Payments this period' : 'Payments on this statement'}</Text>
        {p.open ? null : step('issued', 'Statement issued', `${shortDate(p.end)} · ${peso(money(p.statement), hide)} to pay${p.dueOn ? ` by ${shortDate(p.dueOn)}` : ''}`, c.gold)}
        {p.payments.map((x, i) => step(String(i), `Payment ${i + 1}`, `${shortDate(x.on)}${x.from ? ` · from ${x.from}` : ''}`, c.accent, x.amount))}
        {p.payments.length === 0 ? <Text style={text}>No payments yet.</Text> : null}
      </View>
      <Charged p={p} />
      {actions}
    </View>
  );
}

/** The billing period as a month: arrows step one statement, tapping the name opens the months that have one. */
function StatementPicker({ periods, value, onChange }: { periods: BillingPeriod[]; value: string; onChange: (end: string) => void }) {
  const [open, setOpen] = useState(false);
  // Newest first, so "previous" is the next one in the list.
  const options = periodOptions(periods);
  const at = options.findIndex((o) => o.value === value);
  const endOf = (month: string) => options.find((o) => o.value.slice(0, 7) === month)?.value;
  return (
    <>
      <BudgetMonthBar
        label={options[at]?.label.replace(' statement', '') ?? ''}
        prevDisabled={at < 0 || at >= options.length - 1}
        nextDisabled={at <= 0}
        onPrev={() => onChange(options[at + 1]!.value)}
        onNext={() => onChange(options[at - 1]!.value)}
        onOpen={() => setOpen(true)}
      />
      {open ? (
        <BudgetMonthSheet title="Pick a statement" value={value.slice(0, 7)} enabled={(m) => endOf(m) !== undefined} onPick={(m) => { onChange(endOf(m)!); setOpen(false); }} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

function Charged({ p }: { p: BillingPeriod }) {
  const c = useTheme();
  const { hide } = useHide();
  const { slices, count } = p.charges;
  const total = slices.reduce((sum, x) => sum + x.amount, 0);
  const round = 2 * Math.PI * 56;
  const words = `${count} ${count === 1 ? 'charge' : 'charges'}`;
  const centre = peso(money(total), hide).replace(/\.00$/, '');
  return (
    <View style={[s.box, { borderColor: c.line }]}>
      <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>What was charged</Text>
      {total === 0 ? (
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>Nothing charged in this period.</Text>
      ) : (
        <View style={s.donut}>
          <Svg width={210} height={210} viewBox="0 0 150 150" accessibilityLabel={words}>
            <G transform="rotate(-90 75 75)">
              {slices.map((x, i) => {
                const before = slices.slice(0, i).reduce((sum, y) => sum + y.amount, 0);
                return <Circle key={x.name} r={56} cx={75} cy={75} fill="none" stroke={SLICE_COLORS[i]} strokeWidth={22} strokeDasharray={[Math.max(0, (round * x.amount) / total - 2), round]} strokeDashoffset={(-round * before) / total} />;
              })}
            </G>
            <SvgText x={75} y={75} textAnchor="middle" fill={c.ink} fontFamily={fonts.display} fontSize={centre.length > 7 ? 15 : 17}>{centre}</SvgText>
            <SvgText x={75} y={92} textAnchor="middle" fill={c.muted} fontSize={10}>{words}</SvgText>
          </Svg>
          <View style={{ alignSelf: 'stretch', gap: 6 }}>
            {slices.map((x, i) => (
              <View key={x.name} style={s.legend}>
                <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: SLICE_COLORS[i] }} />
                <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.body, fontSize: 13 }}>{x.name}</Text>
                <Amount value={money(x.amount)} style={{ fontSize: 13 }} />
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const pesos = (n: number | null) => (n === null ? '' : (n / 100).toFixed(2));
const LEVELS = [50, 70, 80, 90];

/** A day of the month: a pill that grows into the days. */
function DayPill({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
  };
  return (
    <View style={{ gap: 6, flexGrow: 1, flexBasis: open ? '100%' : 120 }}>
      <Text style={[s.flab, { color: c.muted, fontFamily: fonts.bodyBold }]}>{label}</Text>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityLabel={`${label}: ${value ? ordinal(Number(value)) : 'not set'}. Change`} accessibilityState={{ expanded: open }} style={[s.pill, { backgroundColor: c.soft, borderColor: open ? c.accent : 'transparent' }]}>
        <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 16 }}>{value ? ordinal(Number(value)) : 'Not set'}  ▾</Text>
      </Pressable>
      {open ? (
        <View style={s.days}>
          <Chip label="Not set" on={value === ''} onPress={() => pick('')} />
          {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
            <Chip key={d} label={d} on={value === d} onPress={() => pick(d)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function CardSettingsSheet({ card, onClose, onSaved }: { card: Card; onClose: () => void; onSaved: () => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const today = isoDate(todayManila());
  const [limit, setLimit] = useState(pesos(card.limit));
  const [editLimit, setEditLimit] = useState(card.limit === null);
  const [statement, setStatement] = useState(card.statementDay?.toString() ?? '');
  const [due, setDue] = useState(card.dueDay?.toString() ?? '');
  const [warnOn, setWarnOn] = useState(card.warnOn);
  const [pct, setPct] = useState(card.warnPct ?? DEFAULT_WARN_PCT);
  const [other, setOther] = useState(!LEVELS.includes(card.warnPct ?? DEFAULT_WARN_PCT));
  const [remindDue, setRemindDue] = useState(card.remindDue);
  const [targetOn, setTargetOn] = useState(card.target !== null);
  const [target, setTarget] = useState(pesos(card.target));
  const [counted, setCounted] = useState(card.targetSince ? 'date' : 'period');
  const [since, setSince] = useState<string>(card.targetSince ?? today);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const parsed = parseCardSettings({
      creditLimit: limit,
      statementDay: statement,
      dueDay: due,
      // The default level is sent empty, so saving works before the goal columns exist.
      warnPct: pct === DEFAULT_WARN_PCT ? '' : String(pct),
      warnOn: warnOn ? '1' : '0',
      remindDue: remindDue ? '1' : '0',
      targetOn: targetOn ? '1' : '0',
      spendTarget: targetOn ? target : '',
      targetSince: targetOn && counted === 'date' ? since : '',
    });
    if (!parsed.ok) return setProblem(parsed.error);
    setBusy(true);
    setProblem(null);
    const r = await saveCardSettings(supabase, card.id, parsed.value);
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved();
  };

  const limitValue = parsePesos(limit);
  const cycle = statement && due ? cycleInfo(today, Number(statement), Number(due)) : null;
  const hint = { color: c.muted, fontFamily: fonts.body, fontSize: 12 } as const;
  const title = (t: string) => <Text style={[s.sec, { color: c.ink, borderTopColor: c.line, fontFamily: fonts.display }]}>{t}</Text>;
  const toggle = (label: string, sub: string, on: boolean, onChange: (v: boolean) => void) => (
    <View style={s.toggle}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{label}</Text>
        <Text style={hint}>{sub}</Text>
      </View>
      <AppSwitch value={on} onValueChange={onChange} label={label} />
    </View>
  );

  return (
    <Sheet title="Card settings" icon="card-outline" subtitle="Limit, statement and due dates, alerts." onClose={onClose}>
      <Text style={hint}>{card.name}</Text>
      {editLimit ? (
        <Field label="Credit limit (₱)">
          <Input value={limit} onChangeText={setLimit} keyboardType="decimal-pad" />
        </Field>
      ) : (
        <Pressable onPress={() => setEditLimit(true)} accessibilityRole="button" accessibilityLabel="Change the credit limit">
          <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.band}>
            <Text style={{ color: '#B9C9DD', fontFamily: fonts.bodyBold, fontSize: 12 }}>Credit limit</Text>
            <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: 32 }}>{limitValue === undefined ? 'Not set' : peso(limitValue, hide)}</Text>
            <Text style={{ color: '#D3EFE6', fontFamily: fonts.body, fontSize: 12 }}>Tap to change</Text>
          </LinearGradient>
        </Pressable>
      )}

      {title('Billing cycle')}
      <View style={s.days}>
        <DayPill label="Statement day" value={statement} onChange={setStatement} />
        <DayPill label="Due day" value={due} onChange={setDue} />
      </View>
      {cycle ? (
        <View style={{ gap: 6 }}>
          <View style={[s.strip, { backgroundColor: c.soft }]}>
            <View style={{ marginLeft: 'auto', width: `${(cycle.toPay * 100) / cycle.longest}%`, height: 6, backgroundColor: c.gold }} />
          </View>
          <Text style={hint}>
            You get {cycle.toPay} days to pay each statement. Buying right after the {ordinal(Number(statement))} gives up to {cycle.longest} days.
          </Text>
        </View>
      ) : null}

      {title('Alerts')}
      {toggle('Warn me near the limit', limitValue === undefined ? 'Needs a credit limit' : `When ${peso(money(Math.round((limitValue * pct) / 100)), hide)} of it is used`, warnOn, setWarnOn)}
      {warnOn ? (
        <View style={s.days}>
          {LEVELS.map((n) => (
            <Chip key={n} label={`${n}%`} on={!other && pct === n} onPress={() => { setOther(false); setPct(n); }} />
          ))}
          <Chip label="Other" on={other} onPress={() => setOther(true)} />
        </View>
      ) : null}
      {warnOn && other ? <Stepper label="Warn at" value={pct} onChange={setPct} min={1} max={100} suffix="%" /> : null}
      {toggle('Remind me before the due date', `${DUE_SOON} days before`, remindDue, setRemindDue)}

      {title('Spend target')}
      {toggle('Track a target', card.target === null ? 'For rewards or an annual fee waiver' : `${peso(money(card.towardTarget), hide)} charged toward it so far`, targetOn, setTargetOn)}
      {targetOn ? (
        <>
          <Field label="Amount (₱)">
            <Input value={target} onChangeText={setTarget} keyboardType="decimal-pad" />
          </Field>
          <SlideSwitch label="Counted" value={counted} onChange={setCounted} options={[{ value: 'period', label: 'Each period' }, { value: 'date', label: 'From a date' }]} />
          {counted === 'date' ? <DateInput label="Count the target from" value={since} onChange={setSince} /> : null}
        </>
      ) : null}
      <SheetActions onClose={onClose} onSave={() => void save()} busy={busy} problem={problem} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 8 },
  two: { flexDirection: 'row', gap: 8 },
  btn: { flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  stat: { flex: 1, borderRadius: 8, padding: 8 },
  paybar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  donut: { alignItems: 'center', gap: 14 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flab: { fontSize: 11, lineHeight: 14, letterSpacing: 0.7, textTransform: 'uppercase' },
  pill: { minHeight: 44, borderRadius: 999, borderWidth: 2, paddingHorizontal: 16, alignSelf: 'flex-start', justifyContent: 'center' },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  band: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, gap: 2 },
  sec: { fontSize: 14, borderTopWidth: 1, paddingTop: 12 },
  strip: { height: 6, borderRadius: 3, overflow: 'hidden' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
