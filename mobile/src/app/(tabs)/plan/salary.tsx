import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { SalaryEvent, Allowance } from '@/lib/engine/types';
import { loadSalary } from '@/lib/salary/load';
import { eventRows, regularRange, yearOf, yearRows } from '@/lib/salary/view';
import type { YearMonth } from '@/lib/domain/dates';
import { AllowanceSheet, EventSheet, useRun } from '~/components/SalarySheets';
import { RaiseWizard, type RaiseKind } from '~/components/RaiseWizard';
import { PayslipBuilder } from '~/components/PayslipBuilder';
import { Dropdown } from '~/components/Dropdown';
import { SaveRow } from '~/components/SaveRow';
import { Field, Input } from '~/components/Sheet';
import { TabsBar } from '~/components/TabsBar';
import { SalaryChart } from '~/components/SalaryChart';
import { AppSwitch } from '~/components/AppSwitch';
import { Amount, Card, Notice, Screen } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { saveAssumptions } from '~/lib/salaryWrite';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';
import { useToast } from '~/components/Toast';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KIND: Record<string, string> = { start: 'Start', merit: 'Merit raise', promotion: 'Promotion', allowance: 'Allowance', adjustment: 'One-off' };

type Open =
  | { kind: 'event'; e: SalaryEvent; delta: number | null }
  | { kind: 'allowance'; a: Allowance }
  | { kind: 'raise'; initial: RaiseKind | null };

export default function Salary() {
  const c = useTheme();
  const toast = useToast();
  const { hide } = useHide();
  const { width } = useWindowDimensions();
  const { data, error, refreshing, reload } = useLoad(async () => {
    const [salary, funds, lines] = await Promise.all([
      loadSalary(supabase),
      supabase.from('funds').select('id, name').is('archived_at', null).order('priority'),
      supabase.from('category_groups').select('id, name').is('archived_at', null).neq('name', 'Transfers').order('sort'),
    ]);
    return { ...salary, funds: (funds.data ?? []) as { id: string; name: string }[], groups: (lines.data ?? []) as { id: string; name: string }[] };
  });
  const [open, setOpen] = useState<Open | null>(null);
  const [tab, setTab] = useState<'timeline' | 'payslip'>('timeline');
  // Opened from the "Pay arrived?" sheet: on that month and cutoff of the payslip builder.
  const link = useLocalSearchParams<{ tab?: string; month?: string; cut?: string; from?: string }>();
  const linkKey = `${link.tab ?? ''}|${link.month ?? ''}|${link.cut ?? ''}`;
  const [seenLink, setSeenLink] = useState('');
  if (link.tab === 'payslip' && seenLink !== linkKey) {
    setSeenLink(linkKey);
    setTab('payslip');
  }
  const [yearIdx, setYearIdx] = useState(0);

  const input = data?.input;
  const hasStart = !!input?.events.some((e) => e.kind === 'start');
  const saved = (message: string) => {
    toast(message);
    void reload();
  };
  const done = () => {
    setOpen(null);
    saved('Salary saved.');
  };
  const row = [s.row];
  const years = data && input ? yearRows(input, Array.from({ length: 6 }, (_, i) => yearOf(data.thisMonth) + i)) : [];
  const cardW = width - 32 - 28; // screen padding and card padding

  return (
    <Screen title="Salary" refreshing={refreshing} onRefresh={reload}>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? <Notice>Loading…</Notice> : null}
      {data && input && !hasStart ? <Notice>No salary on file yet. Run the setup wizard on the web to set your starting pay.</Notice> : null}

      {data && input && hasStart ? (
        <TabsBar
          label="Salary view"
          options={[
            { value: 'timeline', label: 'Timeline' },
            { value: 'payslip', label: 'Payslip builder' },
          ]}
          value={tab}
          onChange={(v) => setTab(v as 'timeline' | 'payslip')}
        />
      ) : null}

      {data && input && hasStart && tab === 'payslip' ? (
        <PayslipBuilder key={linkKey} startMonth={link.month as YearMonth | undefined} startCut={link.cut === 'second' ? 'second' : 'first'} onBackToPay={link.from === 'pay' ? () => router.push({ pathname: '/reminders', params: { pay: 'acct' } }) : undefined} input={input} thisMonth={data.thisMonth as YearMonth} paydays={data.paydays} funds={data.funds} groups={data.groups} onSaved={saved} />
      ) : null}

      {data && input && hasStart && tab === 'timeline' ? (
        <>
          <Card>
            <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Take-home per cutoff</Text>
            <SalaryChart
              range={regularRange(input, data.thisMonth, 60)}
              events={input.events.filter((e) => e.kind !== 'start' && e.kind !== 'adjustment').map((e) => ({ month: e.effectiveMonth, expected: e.status === 'expected' }))}
            />
            <View style={s.legend}>
              <Legend color={c.accent} text="1st cutoff" />
              <Legend color={c.blue} text="2nd cutoff" />
              <Legend color={c.muted} dashed text="Assumed" />
            </View>
          </Card>

          <Card>
            <View style={s.between}>
              <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Events</Text>
              <SmallBtn label="+ Raise" accent onPress={() => setOpen({ kind: 'raise', initial: null })} />
            </View>
            {eventRows(input).map(({ event: e, delta, per }) => (
              <Pressable key={e.id} onPress={() => setOpen({ kind: 'event', e, delta })} accessibilityRole="button" style={row}>
                <View style={s.when}>
                  <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 14 }}>{MON[Number(e.effectiveMonth.slice(5)) - 1]}</Text>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 11 }}>{e.effectiveMonth.slice(0, 4)}</Text>
                </View>
                <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>
                  {e.kind === 'allowance' ? (input.allowances.find((x) => x.id === e.allowanceId)?.name ?? 'Allowance') : (KIND[e.kind] ?? e.kind)}
                  {e.kind === 'merit' && e.pctBp != null ? ` +${e.pctBp / 100}%` : ''}
                  {e.status === 'expected' ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}> expected</Text> : null}
                </Text>
                {delta !== null ? (
                  <View style={{ alignItems: 'flex-end' }}>
                    <Amount value={delta} signed style={{ color: delta >= 0 ? c.accentText : c.err }} />
                    <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 11 }}>a {per}</Text>
                  </View>
                ) : null}
                <Text style={{ color: c.muted, fontSize: 18 }}>›</Text>
              </Pressable>
            ))}
          </Card>

          <Card>
            <View style={s.between}>
              <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Allowances</Text>
              <SmallBtn label="+ Add" onPress={() => setOpen({ kind: 'raise', initial: 'allowance' })} />
            </View>
            {input.allowances.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>None yet.</Text> : null}
            {input.allowances.map((al) => (
              <Pressable key={al.id} onPress={() => setOpen({ kind: 'allowance', a: al })} accessibilityRole="button" style={row}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{al.name}</Text>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{al.frequency === 'monthly' ? 'every month' : `once a year, in ${MON[(al.payMonth ?? 1) - 1]}`}</Text>
                </View>
                <Amount value={al.amount} />
                <Text style={{ color: c.muted, fontSize: 18 }}>›</Text>
              </Pressable>
            ))}
          </Card>

          <ProjectedCard
            key={`${input.assumptions.assumedRaiseOn}-${input.assumptions.assumedRaiseBp}-${input.assumptions.assumedRaiseMonth}`}
            on={input.assumptions.assumedRaiseOn}
            pctBp={input.assumptions.assumedRaiseBp}
            month={input.assumptions.assumedRaiseMonth}
            onSaved={() => saved('Saved.')}
          />

          <Card>
            <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Year by year</Text>
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              snapToInterval={cardW + 10}
              decelerationRate="fast"
              onMomentumScrollEnd={(ev) => setYearIdx(Math.round(ev.nativeEvent.contentOffset.x / (cardW + 10)))}
              contentContainerStyle={{ gap: 10 }}
            >
              {years.map((r) => (
                <View key={r.year} style={[s.year, { width: cardW, backgroundColor: c.soft }]}>
                  <View style={s.between}>
                    <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>
                      {r.year}
                      {r.assumed ? '*' : ''}
                    </Text>
                    <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>base {peso(r.base, hide)}</Text>
                  </View>
                  <View style={s.between}>
                    <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>1st cutoff</Text>
                    <Amount value={r.first} />
                  </View>
                  <View style={s.between}>
                    <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>2nd cutoff</Text>
                    <Amount value={r.second} />
                  </View>
                  <View style={s.between}>
                    <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Tax −{peso(r.tax, hide)}</Text>
                    {r.bonusNet > 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Bonuses +{peso(r.bonusNet, hide)}</Text> : null}
                  </View>
                </View>
              ))}
            </ScrollView>
            <View style={s.dots}>
              {years.map((r, i) => (
                <View key={r.year} style={[s.dot, { backgroundColor: i === yearIdx ? c.accent : c.line }]} />
              ))}
            </View>
          </Card>
        </>
      ) : null}

      {data && input && open?.kind === 'event' ? <EventSheet e={open.e} delta={open.delta} onClose={() => setOpen(null)} onSaved={done} /> : null}
      {data && input && open?.kind === 'allowance' ? <AllowanceSheet a={open.a} onClose={() => setOpen(null)} onSaved={done} /> : null}
      {data && input && open?.kind === 'raise' ? (
        <RaiseWizard input={input} thisMonth={data.thisMonth as YearMonth} placeable={data.placeable} initialKind={open.initial} onClose={() => setOpen(null)} onSaved={done} />
      ) : null}
    </Screen>
  );
}

/** "Assume a raise every year": the switch, the percent and the month it lands, on the card itself. Save shows once something changed. */
function ProjectedCard({ on: onIn, pctBp, month: monthIn, onSaved }: { on: boolean; pctBp: number; month: number; onSaved: () => void }) {
  const c = useTheme();
  const [on, setOn] = useState(onIn);
  const [pct, setPct] = useState(String(pctBp / 100));
  const [month, setMonth] = useState(monthIn);
  const [err, setErr] = useState<string | null>(null);
  const { problem, busy, run } = useRun(onSaved);
  const dirty = on !== onIn || month !== monthIn || Math.round(Number(pct) * 100) !== pctBp;
  const save = () => {
    const bp = Math.round(Number(pct) * 100);
    if (pct.trim() === '' || !Number.isFinite(bp) || bp < 0) return setErr('Enter a raise percent.');
    setErr(null);
    void run(() => saveAssumptions(supabase, { on, pctBp: bp, month }));
  };
  return (
    <Card>
      <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Projected raises</Text>
      <View style={s.between}>
        <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.body, fontSize: 15 }}>Assume a raise every year</Text>
        <AppSwitch value={on} onValueChange={setOn} label="Assume a raise every year" />
      </View>
      <Field label="Raise (%)">
        <Input value={pct} onChangeText={setPct} keyboardType="decimal-pad" placeholder="5" />
      </Field>
      <Field label="In the month of">
        <Dropdown showLabel={false} label="In the month of" value={String(month)} options={MON.map((m, i) => ({ value: String(i + 1), label: m }))} onChange={(v) => setMonth(Number(v))} />
      </Field>
      {dirty ? <SaveRow onSave={save} busy={busy} problem={err ?? problem} /> : null}
    </Card>
  );
}

function Legend({ color, text, dashed }: { color: string; text: string; dashed?: boolean }) {
  const c = useTheme();
  return (
    <View style={s.legendItem}>
      <View style={dashed ? { width: 18, borderTopWidth: 2, borderStyle: 'dashed', borderColor: color } : { width: 18, height: 5, borderRadius: 3, backgroundColor: color }} />
      <Text style={{ color: c.ink, fontFamily: fonts.body, fontSize: 13 }}>{text}</Text>
    </View>
  );
}

function SmallBtn({ label: text, onPress, accent }: { label: string; onPress: () => void; accent?: boolean }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[s.small, { backgroundColor: accent ? c.accent : c.soft }]}>
      <Text style={{ color: accent ? c.onAccent : c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>{text}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 16 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  when: { width: 44, alignItems: 'center' },
  small: { minHeight: 36, borderRadius: 999, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  year: { borderRadius: 10, padding: 12, gap: 6 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
