import { cleanOrder, monthOrder } from '@/lib/engine/funds';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { money, sum } from '@/lib/domain/money';
import { runProjection } from '@/lib/engine/projection';
import { budgetChoices, onBudget, SCHEDULED } from '@/lib/funds/budget-choice';
import { forecastInput, forecastRows, savedThisMonth, totalBalance, yearEnds } from '@/lib/funds/forecast';
import { loadFunds, type FundsData } from '@/lib/funds/load';
import { ForecastChart, type FundMeta } from '~/components/ForecastChart';
import { HeroEye } from '~/components/HeroEye';
import { BulkMonthsSheet, MonthChangeSheet } from '~/components/MonthSheets';
import { SavingsSwitch } from '~/components/SavingsSwitch';
import { SlideSwitch } from '~/components/SlideSwitch';
import { Amount, Body, Card, Chip, Loading, Notice, Screen } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';
import { useToast } from '~/components/Toast';

const PALETTE = ['#34D399', '#7FA8FF', '#F6C453', '#C4A0FF', '#5CD0E6', '#F28BC8'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (m: string) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

function Pill({ text, warn }: { text: string; warn?: boolean }) {
  const c = useTheme();
  return (
    <View style={[s.pill, { backgroundColor: c.soft }]}>
      <Text style={{ color: warn ? c.gold : c.muted, fontFamily: fonts.bodyBold, fontSize: 10 }}>{text}</Text>
    </View>
  );
}

/** A bar split by fund, widths in proportion to each part. */
function Split({ parts, funds, height }: { parts: number[]; funds: FundMeta[]; height: number }) {
  const total = parts.reduce((a, b) => a + b, 0) || 1;
  return (
    <View style={{ flexDirection: 'row', height, borderRadius: height / 2, overflow: 'hidden', backgroundColor: 'rgba(128,128,128,0.2)', gap: 1 }}>
      {funds.map((f, i) => (
        <View key={f.id} style={{ width: `${(Math.max(0, parts[i] ?? 0) / total) * 100}%`, backgroundColor: f.color }} />
      ))}
    </View>
  );
}

function build(d: FundsData, budget: string) {
  const start = d.budget.salary.thisMonth;
  const scheduled = forecastInput(d, start, 60);
  const input = onBudget(scheduled, d.budget.plans, budget);
  const run = runProjection(input, { includeExpected: true });
  const hasExpected = run.some((m) => m.expected);
  const without = hasExpected ? runProjection(input, { includeExpected: false }) : null;
  return {
    rows: forecastRows(run, new Set(d.overrides.map((o) => o.month)), d.held),
    withoutTotal: without ? totalBalance(forecastRows(without, new Set(), d.held)[59]!) : null,
  };
}

export default function Forecast() {
  const c = useTheme();
  const toast = useToast();
  const { hide } = useHide();
  const { data, error, refreshing, reload } = useLoad(() => loadFunds(supabase));
  const [view, setView] = useState<'chart' | 'years'>('chart');
  const [budget, setBudget] = useState<string>(SCHEDULED);
  const [stacked, setStacked] = useState(true);
  const [vis, setVis] = useState<Set<string> | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [bulk, setBulk] = useState(false);

  const hasStart = !!data?.budget.salary.input.events.some((e) => e.kind === 'start');
  const ready = !!data && hasStart && data.funds.length > 0;
  const built = ready ? build(data, budget) : null;
  const rows = built?.rows ?? [];
  const choices = data ? budgetChoices(data.budget.plans) : [];
  const funds: FundMeta[] = data ? data.funds.map((f, i) => ({ id: f.id, name: f.name, color: data.colors.get(f.id) ?? PALETTE[i % PALETTE.length]!, resets: f.rule === 'reset' && f.id !== data.budget.salary.input.settings.savingsPlanFundId })) : [];
  const shownIds = vis ?? new Set(funds.map((f) => f.id));
  const shown = funds.filter((f) => shownIds.has(f.id));
  const last = rows[rows.length - 1];
  const total = last ? totalBalance(last) : money(0);
  const startTotal = data ? sum(data.funds.map((f) => data.fundStart[f.id] ?? money(0))) : money(0);
  const years = [...new Set(rows.map((r) => r.year))];
  const shownYear = year ?? rows[Math.min(11, rows.length - 1)]?.year ?? new Date().getFullYear();
  const row = sel ? (rows.find((r) => r.month === sel) ?? null) : null;
  const name = new Map((data?.funds ?? []).map((f) => [f.id, f.name]));
  const planId = data?.budget.salary.input.settings.savingsPlanFundId ?? null;

  const toggle = (id: string) => {
    setVis((v) => {
      const cur = v ?? new Set(funds.map((f) => f.id));
      if (cur.size === funds.length) return new Set([id]);
      const n = new Set(cur);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n.size ? n : null;
    });
  };

  const monthSaved = (r: (typeof rows)[number]) => funds.map((f) => savedThisMonth(r, f.id));
  const yearRows = rows.filter((r) => r.year === shownYear);
  const marks: Record<string, 'pinned' | 'skipped'> = {};
  for (const o of data?.overrides ?? []) {
    if (!yearRows.some((r) => r.month === o.month)) continue;
    if (Object.keys(o.pins ?? {}).length) marks[o.month] = 'pinned';
    else if ((o.skips ?? []).length) marks[o.month] = 'skipped';
  }

  return (
    <Screen title="Savings" heroEye={ready && !!last} refreshing={refreshing} onRefresh={reload}>
      <SavingsSwitch current="forecast" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? <Loading shape="forecast" /> : null}
      {data && !hasStart ? <Notice>The forecast needs your salary. Add it under Salary.</Notice> : null}
      {data && hasStart && data.funds.length === 0 ? <Notice>The forecast needs at least one fund to fill from your savings pool. Add one under Funds.</Notice> : null}

      {ready && last ? (
        <>
          <SlideSwitch
            label="Forecast view"
            value={view}
            options={[{ value: 'chart', label: 'Chart' }, { value: 'years', label: 'Year by year' }]}
            onChange={(v) => setView(v as 'chart' | 'years')}
          />

          <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
            <Text style={[s.heroLabel, { fontFamily: fonts.bodyBold }]}>{label(last.month).toUpperCase()}, ALL MY FUNDS TOGETHER</Text>
            <View style={s.between}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Amount value={total} fit style={{ color: '#fff', fontFamily: fonts.display, fontSize: 36, lineHeight: 42 }} />
              </View>
              <HeroEye />
            </View>
            <Text style={{ color: '#d3efe6', fontFamily: fonts.body, fontSize: 14 }}>
              up {peso(money(total - startTotal), hide)} from {peso(startTotal, hide)} today
            </Text>
            {built?.withoutTotal != null && Math.abs(total - built.withoutTotal) > 50 ? (
              <Text style={{ color: '#fff', fontFamily: fonts.body, fontSize: 13 }}>
                Without your expected raises: {peso(money(built.withoutTotal), hide)} ({peso(money(built.withoutTotal - total), hide)}).
              </Text>
            ) : null}
            {choices.length > 0 ? (
              <View style={{ gap: 6, marginVertical: 6 }}>
                <Text style={{ color: '#B9C9DD', fontFamily: fonts.bodyBold, fontSize: 12 }}>Budget</Text>
                <View style={s.chips}>
                  {choices.map((x) => (
                    <Pressable key={x.key} onPress={() => setBudget(x.key)} accessibilityRole="button" accessibilityState={{ selected: budget === x.key }} style={[s.heroChip, budget === x.key && { backgroundColor: '#fff' }]}>
                      <Text style={{ color: budget === x.key ? '#0b1524' : '#fff', fontFamily: fonts.bodyBold, fontSize: 13 }}>{x.label}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={{ color: '#d3efe6', fontFamily: fonts.body, fontSize: 12 }}>{choices.find((x) => x.key === budget)?.note}</Text>
              </View>
            ) : null}
          </LinearGradient>

          {view === 'chart' ? (
            <Card>
              <View style={[s.between, { flexWrap: 'wrap', gap: 8 }]}>
                <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Fund balances</Text>
                <View style={s.chips}>
                  <Chip label="Stacked" on={stacked} onPress={() => setStacked(true)} />
                  <Chip label="Lines" on={!stacked} onPress={() => setStacked(false)} />
                </View>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <Chip label="All funds" on={shownIds.size === funds.length} onPress={() => setVis(null)} />
                {funds.map((f) => (
                  <Chip key={f.id} label={f.name} on={shownIds.has(f.id)} onPress={() => toggle(f.id)} />
                ))}
              </ScrollView>
              <ForecastChart rows={rows} funds={shown} stacked={stacked} onPick={setSel} sel={sel} />
              <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>▼ marks a month with an override.</Text>
              {funds.map((f) => (
                <View key={f.id} style={s.between}>
                  <View style={[s.row, { flex: 1 }]}>
                    <View style={[s.dot, { backgroundColor: f.color }]} />
                    <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.body, fontSize: 14, flexShrink: 1 }}>{f.name}</Text>
                  </View>
                  <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{peso(last.funds[f.id]?.balance ?? money(0), hide)}</Text>
                </View>
              ))}
            </Card>
          ) : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {years.map((y) => (
                  <Chip key={y} label={String(y)} on={y === shownYear} onPress={() => setYear(y)} />
                ))}
              </ScrollView>

              <View style={s.between}>
                <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Year by year</Text>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Pick a year to see its months</Text>
              </View>
              {yearEnds(rows).map((e) => {
                const t = totalBalance(e);
                return (
                  <Pressable key={e.year} onPress={() => setYear(e.year)} accessibilityRole="button" accessibilityLabel={`${e.year}${e.assumed ? ', assumed' : ''}`} accessibilityState={{ selected: e.year === shownYear }}>
                    <Card style={{ borderColor: e.year === shownYear ? c.accent : c.line, borderStyle: e.assumed ? 'dashed' : 'solid' }}>
                      <View style={[s.row, { gap: 14, alignItems: 'center' }]}>
                        <View style={{ width: 62 }}>
                          <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 17 }}>
                            {e.year}
                            {e.assumed ? '*' : ''}
                          </Text>
                          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 11 }}>end of year</Text>
                        </View>
                        <View style={{ flex: 1, gap: 5 }}>
                          <Amount value={t} fit style={{ fontFamily: fonts.display, fontSize: 18 }} />
                          <Split parts={funds.map((f) => e.funds[f.id]?.balance ?? 0)} funds={funds} height={8} />
                          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{peso(e.take, hide)} take-home a month</Text>
                        </View>
                      </View>
                    </Card>
                  </Pressable>
                );
              })}
              <View style={[s.chips, { gap: 12 }]}>
                {funds.map((f) => (
                  <View key={f.id} style={[s.row, { gap: 5 }]}>
                    <View style={[s.sq, { backgroundColor: f.color }]} />
                    <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{f.name}</Text>
                  </View>
                ))}
              </View>

              <Card>
                <View style={s.between}>
                  <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>{shownYear} month by month</Text>
                  <Pressable onPress={() => setBulk(true)} accessibilityRole="button" style={[s.green, { backgroundColor: c.tint }]}>
                    <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 13 }}>Edit in bulk</Text>
                  </Pressable>
                </View>
                <View style={s.grid}>
                  {yearRows.map((r) => {
                    const parts = monthSaved(r);
                    return (
                      <Pressable
                        key={r.month}
                        onPress={() => setSel(r.month)}
                        accessibilityRole="button"
                        accessibilityLabel={`${label(r.month)}${r.override ? ', changed' : ''}${r.bonuses.length ? ', bonus month' : ''}`}
                        style={[s.month, { backgroundColor: c.soft, borderColor: r.override ? c.gold : 'transparent' }]}
                      >
                        <View style={s.between}>
                          <View style={[s.row, { gap: 4 }]}>
                            <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>{MON[Number(r.month.slice(5)) - 1]}</Text>
                            {r.bonuses.length ? <Ionicons name="gift-outline" size={14} color={c.accentText} /> : null}
                          </View>
                          {r.override ? <View style={[s.tri, { borderTopColor: c.gold }]} /> : null}
                        </View>
                        <Amount value={money(parts.reduce((a, b) => a + b, 0))} fit style={{ fontSize: 14 }} />
                        <Split parts={parts} funds={funds} height={6} />
                        <View style={[s.chips, { gap: 4, minHeight: 18 }]}>
                          {r.override ? <Pill text="Changed" /> : null}
                          {r.tight ? <Pill text="Tight" warn /> : null}
                          {r.assumed ? <Pill text="assumed" warn /> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Each bar splits the month’s savings by fund. Changed marks an override. The gift icon marks a bonus month. * or assumed means assumed raises.</Text>
              </Card>
            </>
          )}

          <Card>
            <Text style={[s.h2, { color: c.ink, fontFamily: fonts.display }]}>Months that differ</Text>
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>Months you changed from the default order.</Text>
            {data!.overrides.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>None. Every month follows the default.</Text> : null}
            {[...data!.overrides].sort((a, b) => a.month.localeCompare(b.month)).map((o) => {
              const what = [
                o.order && o.order.length ? `New order (${name.get(o.order[0]!) ?? 'a fund'} first)` : '',
                Object.keys(o.pins ?? {}).length ? `Pinned ${Object.entries(o.pins ?? {}).map(([id, a]) => `${name.get(id) ?? 'fund'} ${peso(money(a as number), hide)}`).join(', ')}` : '',
                (o.skips ?? []).length ? `Skipped ${(o.skips ?? []).map((id) => name.get(id) ?? 'fund').join(', ')}` : '',
                o.overflow ? (o.overflow === 'none' ? 'Bonus savings left unplaced' : `Bonus savings to ${name.get(o.overflow) ?? 'a fund'} first`) : '',
              ].filter(Boolean).join(' · ');
              const note = data!.notes.get(o.month);
              return (
                <Pressable key={o.month} onPress={() => setSel(o.month)} accessibilityRole="button" style={{ paddingVertical: 6 }}>
                  <Body bold>
                    {label(o.month)}
                    {note ? ` · ${note}` : ''}
                  </Body>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>{what}</Text>
                </Pressable>
              );
            })}
          </Card>
        </>
      ) : null}

      {data && row
        ? (() => {
            const general = monthOrder(data.funds.filter((f) => f.id !== planId), row.month).map((f) => f.id);
            const ov = data.overrides.find((o) => o.month === row.month);
            return (
              <MonthChangeSheet
                key={row.month}
                row={row}
                funds={general.map((id) => funds.find((f) => f.id === id)!).filter(Boolean)}
                order={ov?.order ? cleanOrder(ov.order, general) : null}
                pins={Object.fromEntries(Object.entries(ov?.pins ?? {}).map(([k, v]) => [k, v as number]))}
                skips={ov?.skips ?? []}
                note={data.notes.get(row.month) ?? ''}
                overflow={ov?.overflow ?? null}
                onClose={() => setSel(null)}
                onSaved={(message) => {
                  setSel(null);
                  toast(message ?? 'Month saved.');
                  void reload();
                }}
              />
            );
          })()
        : null}
      {data && bulk ? (
        <BulkMonthsSheet
          months={yearRows.map((r) => r.month)}
          funds={funds.filter((f) => f.id !== planId)}
          marks={marks}
          onClose={() => setBulk(false)}
          onSaved={(message) => {
            setBulk(false);
            toast(message ?? 'Months saved.');
            void reload();
          }}
        />
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: 14, padding: 18, gap: 6 },
  heroLabel: { color: '#bfe9dc', fontSize: 12, letterSpacing: 0.8 },
  h2: { fontSize: 18 },
  heroChip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  sq: { width: 10, height: 10, borderRadius: 2 },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  green: { minHeight: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  month: { flexBasis: '30%', flexGrow: 1, borderRadius: 12, borderWidth: 1.5, padding: 10, gap: 6, minHeight: 96 },
  tri: { width: 0, height: 0, borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 8, borderLeftColor: 'transparent', borderRightColor: 'transparent' },
});
