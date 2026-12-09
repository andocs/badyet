import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BudgetData } from '@/lib/budget/load';
import { monthLabel } from '@/lib/budget/screen';
import { money, sum, type Money } from '@/lib/domain/money';
import type { ProjectionMonth } from '@/lib/engine/projection';
import { AppSwitch } from '~/components/AppSwitch';
import { Amount, Body, Card } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { fonts, useTheme } from '~/lib/theme';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CHART = 150;

/** "<year> by month": a stacked bar per month (tap picks it), the raise circle, and the compare switch under the chart. */
export function BudgetYearCard({ year, run, selected, onPick, data, colors, cmp, onCmp }: { year: number; run: ProjectionMonth[]; selected: string; onPick: (month: string) => void; data: BudgetData; colors: string[]; cmp: boolean; onCmp: (v: boolean) => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const maxTake = Math.max(...run.map((m) => m.pay.takeHome), 1);
  const catGroup = new Map(data.categories.map((x) => [x.id, x.groupId]));
  const lineGroup = new Map(data.lines.map((l) => [l.id, catGroup.get(l.categoryId)]));
  return (
    <Card style={{ gap: 12 }}>
      <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{year} by month</Text>
      <View style={s.legend}>
        {data.groups.map((g, i) => (
          <View key={g.id} style={s.legendItem}>
            <View style={[s.sq, { backgroundColor: colors[i % colors.length] }]} />
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{g.name}</Text>
          </View>
        ))}
        <View style={s.legendItem}>
          <View style={[s.sq, { backgroundColor: c.soft }]} />
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Left</Text>
        </View>
      </View>
      <View style={s.chart}>
        {run.map((m) => {
          const take = m.pay.takeHome;
          const totals = data.groups.map((g) => sum(m.budget.lines.filter((l) => lineGroup.get(l.lineId) === g.id).map((l) => l.total)));
          const left = Math.max(0, take - sum(totals));
          const on = m.month === selected;
          const short = MON[Number(m.month.slice(5)) - 1]!;
          return (
            <Pressable
              key={m.month}
              onPress={() => onPick(m.month)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${monthLabel(m.month)}: take-home ${peso(money(take), hide)}${m.expected ? ', includes an expected raise' : ''}`}
              style={s.col}
            >
              <View style={[s.mark, { borderColor: m.expected ? c.accentText : 'transparent' }]} />
              <View style={{ width: '100%', borderRadius: 7, borderWidth: 2, borderColor: on ? c.accent : 'transparent', height: Math.max(6, (take / maxTake) * CHART) + 4 }}>
                <View style={{ flex: 1, borderRadius: 5, overflow: 'hidden' }}>
                  <View style={{ flex: left, backgroundColor: c.soft }} />
                  {[...data.groups].reverse().map((g, ri) => {
                    const i = data.groups.length - 1 - ri;
                    return <View key={g.id} style={{ flex: totals[i]!, backgroundColor: colors[i % colors.length] }} />;
                  })}
                </View>
              </View>
              <Text style={{ color: on ? c.accentText : c.muted, fontFamily: on ? fonts.bodyBold : fonts.body, fontSize: 11 }}>{short}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={[s.switchRow, { borderTopColor: c.line }]}>
        <Body style={{ flex: 1, fontSize: 14 }}>Compare without expected raises</Body>
        <AppSwitch value={cmp} onValueChange={onCmp} label="Compare without expected raises" />
      </View>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Bar height = take-home. Colours = where it goes; the grey top is what is left. ○ = includes an expected raise.</Text>
    </Card>
  );
}

/** The chosen month with and without the expected raises, as on the web. */
export function BudgetCompareCard({ shown, without }: { shown: ProjectionMonth; without: ProjectionMonth | null }) {
  const c = useTheme();
  if (!shown.expected || !without) {
    return (
      <Card>
        <Body bold>Nothing to compare</Body>
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>No expected raise has taken effect by {monthLabel(shown.month)}.</Text>
      </Card>
    );
  }
  const tops = (m: ProjectionMonth) => sum(m.budget.lines.flatMap((l) => l.topUps.map((t) => money(t.first + t.second))));
  const rest = (m: ProjectionMonth) => money(m.budget.rest.first + m.budget.rest.second);
  const rows: [string, Money, Money][] = [
    ['Take-home', shown.pay.takeHome, without.pay.takeHome],
    ['Top-ups you tied to the raise', tops(shown), tops(without)],
    ['Planned (every other line)', money(shown.budget.planned.first + shown.budget.planned.second - tops(shown)), money(without.budget.planned.first + without.budget.planned.second - tops(without))],
    ['Whatever is left', rest(shown), rest(without)],
  ];
  return (
    <Card style={{ gap: 10 }}>
      <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{monthLabel(shown.month)}, with and without your expected raises</Text>
      {rows.map(([name, a, b]) => (
        <View key={name} style={{ gap: 2 }}>
          <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 12 }}>{name}</Text>
          <View style={s.cmpRow}>
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>With <Amount value={a} style={{ fontSize: 13 }} /></Text>
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>Without <Amount value={b} style={{ fontSize: 13 }} /></Text>
            <Amount value={money(a - b)} signed style={{ fontSize: 13, color: a - b >= 0 ? c.accentText : c.err }} />
          </View>
        </View>
      ))}
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>&quot;Without&quot; means the expected raises never happen, so the top-ups you tied to them disappear too.</Text>
    </Card>
  );
}

const s = StyleSheet.create({
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  sq: { width: 10, height: 10, borderRadius: 3 },
  chart: { height: CHART + 50, flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  col: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'flex-end', gap: 3, minHeight: 44 },
  mark: { height: 11, width: 9, borderRadius: 5, borderWidth: 1.5 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, paddingTop: 6 },
  cmpRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
});
