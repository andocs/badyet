import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import { addMonths, isoDate, monthOf, type YearMonth } from '@/lib/domain/dates';
import { money } from '@/lib/domain/money';
import { donutArcs, firstMonth, gridStep, historyView, loadHistory, monthName, monthShort, seriesColor, shortAmount, type Range, type Slice } from '@/lib/history/months';
import { shortDate } from '@/lib/now/format';
import { todayManila } from '@/lib/plans/validate';
import { Skeleton } from '~/components/Skeleton';
import { SlideSwitch } from '~/components/SlideSwitch';
import { Amount, Body, Card, Notice, Screen } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

type Data = ReturnType<typeof historyView>;

const RANGES = [{ value: '1', label: '1M' }, { value: '3', label: '3M' }, { value: '6', label: '6M' }, { value: '12', label: '1Y' }];

/** Past spending in charts. `top` sits above everything (the Today / History switch on Now). */
export function HistoryScreen({ top }: { top?: ReactNode }) {
  const c = useTheme();
  const { hide } = useHide();
  const { data, error, refreshing, reload } = useLoad(() => loadHistory(supabase, isoDate(todayManila())));
  // null = this month.
  const [chosen, setMonth] = useState<YearMonth | null>(null);
  const [range, setRange] = useState<Range>(1);
  const [picked, setPicked] = useState<string | null>(null);

  if (!data) {
    return (
      <Screen title="History" refreshing={refreshing} onRefresh={reload}>
        {top}
        {error ? (
          <Notice tone="error">{error}</Notice>
        ) : (
          <View style={{ gap: 12 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
            <Skeleton height={48} radius={999} />
            <Skeleton height={140} radius={14} />
            <Skeleton height={220} />
            <Skeleton height={220} />
          </View>
        )}
      </Screen>
    );
  }

  const now = monthOf(data.today);
  const month = chosen ?? now;
  const v = historyView(data, month, range);
  const open = v.categories.find((x) => x.key === picked);
  const step = (by: number) => {
    setMonth(addMonths(month, by));
    setPicked(null);
  };
  const toggle = (key: string) => setPicked((p) => (p === key ? null : key));
  const change = v.change === null ? null : v.change === 0 ? `Same as ${v.versus}` : `${peso(money(Math.abs(v.change)), hide)} ${v.change < 0 ? 'less' : 'more'} than ${v.versus}`;

  return (
    <Screen title="History" refreshing={refreshing} onRefresh={reload}>
      {top}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <View style={s.stepper}>
        <Step label="Earlier month" sign="‹" disabled={month <= firstMonth(data)} onPress={() => step(-1)} />
        <Text style={{ flex: 1, textAlign: 'center', color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{v.label}</Text>
        <Step label="Later month" sign="›" disabled={month >= now} onPress={() => step(1)} />
      </View>
      <SlideSwitch label="Range" options={RANGES} value={String(range)} onChange={(x) => { setRange(Number(x) as Range); setPicked(null); }} />
      <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
        <Text style={{ color: '#bfe9dc', fontFamily: fonts.bodyBold, fontSize: 13 }}>{v.heading}</Text>
        <Amount value={money(v.total)} style={{ color: '#ffffff', fontFamily: fonts.display, fontSize: 32, lineHeight: 40 }} />
        <View style={s.pills}>
          {[change, `${peso(money(v.perDay), hide)} a day`, `${v.count} ${v.count === 1 ? 'purchase' : 'purchases'}`].map((text) =>
            text ? (
              <View key={text} style={s.pill}>
                <Text style={{ color: '#e8eef7', fontFamily: fonts.bodyBold, fontSize: 12 }}>{text}</Text>
              </View>
            ) : null,
          )}
        </View>
      </LinearGradient>
      <Card>
        <Heading>By category</Heading>
        <Donut slices={v.categories} total={v.total} count={`${v.categoryCount} ${v.categoryCount === 1 ? 'category' : 'categories'}`} picked={picked} onPick={toggle} />
        {open ? (
          <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
            <Body bold>{open.name}</Body>
            {open.rows.map((r) => (
              <View key={r.id} style={s.line}>
                <View style={{ flex: 1 }}>
                  <Body>{r.merchant ?? (r.amount > 0 ? 'Refund' : 'Expense')}</Body>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
                    {shortDate(r.date)} · {data.accounts[r.accountId] ?? 'Removed account'}
                    {r.amount > 0 ? ' · refund' : ''}
                  </Text>
                </View>
                <Amount value={money(-r.amount)} style={{ fontSize: 14 }} />
              </View>
            ))}
          </View>
        ) : v.categories.length > 0 ? (
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Tap a category to see its purchases.</Text>
        ) : null}
      </Card>
      <Card>
        <Heading>By account</Heading>
        <Donut slices={v.accounts} total={v.total} count={`${v.accountCount} ${v.accountCount === 1 ? 'account' : 'accounts'}`} />
      </Card>
      <Card>
        <Heading>{month === now ? 'Last six months' : `Six months to ${monthName(month)}`}</Heading>
        <Bars bars={v.bars} />
      </Card>
      <Card>
        <Heading>{month === now ? 'Pace against last month' : `${monthName(month)} against ${monthName(v.pace.previousMonth)}`}</Heading>
        <Pace pace={v.pace} />
      </Card>
      <Card>
        <Heading>Where it went most</Heading>
        {v.places.length === 0 ? <Body style={{ color: c.muted }}>Nothing recorded.</Body> : null}
        {v.places.map((p, i) => (
          <View key={p.name} style={s.line}>
            <View style={[s.avatar, { backgroundColor: seriesColor(i) }]}>
              <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: 13 }}>{p.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Body bold>{p.name}</Body>
              <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
                {p.count} {p.count === 1 ? 'purchase' : 'purchases'}
              </Text>
            </View>
            <Amount value={money(p.total)} />
          </View>
        ))}
      </Card>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>Confirmed spending, less refunds. Transfers and lending are not counted.</Text>
    </Screen>
  );
}

function Heading({ children }: { children: ReactNode }) {
  const c = useTheme();
  return <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 16 }}>{children}</Text>;
}

function Step({ label, sign, disabled, onPress }: { label: string; sign: string; disabled: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} style={[s.step, { backgroundColor: c.soft, borderColor: c.line, opacity: disabled ? 0.4 : 1 }]}>
      <Text style={{ color: c.ink, fontSize: 20 }}>{sign}</Text>
    </Pressable>
  );
}

function Donut({ slices, total, count, picked, onPick }: { slices: Slice[]; total: number; count: string; picked?: string | null; onPick?: (key: string) => void }) {
  const c = useTheme();
  const { hide } = useHide();
  if (slices.length === 0) return <Body style={{ color: c.muted }}>Nothing recorded.</Body>;
  const arcs = donutArcs(slices, 56);
  return (
    <View style={s.donutRow}>
      <Svg width={150} height={150} viewBox="0 0 150 150" accessibilityLabel={`${count}. ${arcs.map((a) => `${a.name} ${a.percent}%`).join(', ')}`}>
        <G transform="rotate(-90 75 75)">
          {arcs.map((a) => (
            <Circle key={a.key} r={56} cx={75} cy={75} fill="none" stroke={a.color} strokeWidth={picked === a.key ? 30 : 22} strokeDasharray={`${a.length} ${a.rest}`} strokeDashoffset={-a.offset} />
          ))}
        </G>
        <SvgText x={75} y={73} textAnchor="middle" fill={c.ink} fontFamily={fonts.display} fontSize={19}>
          {hide ? '•••' : `₱${shortAmount(total)}`}
        </SvgText>
        <SvgText x={75} y={91} textAnchor="middle" fill={c.muted} fontFamily={fonts.bodyBold} fontSize={11}>
          {count}
        </SvgText>
      </Svg>
      <View style={s.legend}>
        {slices.map((x) => (
          <Pressable
            key={x.key}
            onPress={onPick ? () => onPick(x.key) : undefined}
            disabled={!onPick}
            accessibilityRole={onPick ? 'button' : 'text'}
            accessibilityState={onPick ? { expanded: picked === x.key } : undefined}
            style={[s.legendRow, { minHeight: onPick ? 40 : 28, backgroundColor: picked === x.key ? c.tint : 'transparent' }]}
          >
            <View style={[s.swatch, { backgroundColor: x.color }]} />
            <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.body, fontSize: 13 }}>{x.name}</Text>
            <Amount value={money(x.amount)} style={{ fontSize: 13 }} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Bars({ bars }: { bars: Data['bars'] }) {
  const c = useTheme();
  const { hide } = useHide();
  const step = gridStep(Math.max(...bars.map((b) => b.total)));
  const y = (value: number) => 150 - (Math.max(0, value) / (step * 3)) * 134;
  const short = (value: number) => (hide ? '•••' : shortAmount(value));
  return (
    <View style={{ width: '100%', aspectRatio: 300 / 172 }} accessible accessibilityLabel={`Spending by month. ${bars.map((b) => `${monthName(b.month)} ${hide ? 'hidden' : shortAmount(b.total)}`).join(', ')}`}>
    <Svg width="100%" height="100%" viewBox="0 0 300 172">
      {[1, 2, 3].map((i) => (
        <G key={i}>
          <Line x1={0} x2={300} y1={y(step * i)} y2={y(step * i)} stroke={c.line} />
          <SvgText x={0} y={y(step * i) - 3} fill={c.muted} fontSize={10}>
            {short(step * i)}
          </SvgText>
        </G>
      ))}
      {bars.map((b, i) => {
        const centre = 25 + i * 50;
        const top = y(b.total);
        const round = Math.min(4, 150 - top);
        return (
          <G key={b.month}>
            <Path d={`M${centre - 11} 150V${top + round}q0-${round} 4-${round}h14q4 0 4 ${round}V150z`} fill={i === 5 ? c.accent : seriesColor(0)} />
            <SvgText x={centre} y={165} textAnchor="middle" fill={c.muted} fontFamily={fonts.bodyBold} fontSize={11}>
              {monthShort(b.month)}
            </SvgText>
            {i >= 4 ? (
              <SvgText x={centre} y={top - 5} textAnchor="middle" fill={c.ink} fontFamily={fonts.bodyBold} fontSize={11}>
                {short(b.total)}
              </SvgText>
            ) : null}
          </G>
        );
      })}
    </Svg>
    </View>
  );
}

function Pace({ pace }: { pace: Data['pace'] }) {
  const c = useTheme();
  const max = Math.max(1, ...pace.current, ...pace.previous);
  const x = (i: number) => (i / (pace.days - 1)) * 292 + 4;
  const y = (value: number) => 108 - (Math.max(0, value) / max) * 100;
  const path = (list: number[]) => list.map((value, i) => `${i === 0 ? 'M' : 'L'}${x(i)} ${y(value)}`).join(' ');
  const end = pace.current.length - 1;
  return (
    <>
      <View style={{ width: '100%', aspectRatio: 300 / 130 }} accessible accessibilityLabel={`${monthName(pace.month)} against ${monthName(pace.previousMonth)}, running total by day`}>
      <Svg width="100%" height="100%" viewBox="0 0 300 130">
        <Line x1={0} x2={300} y1={110} y2={110} stroke={c.line} />
        <Path d={path(pace.previous)} fill="none" stroke={c.muted} strokeWidth={2} strokeDasharray="5 4" />
        <Path d={path(pace.current)} fill="none" stroke={c.accent} strokeWidth={2.5} />
        <Circle cx={x(end)} cy={y(pace.current[end]!)} r={4.5} fill={c.accent} stroke={c.surface} strokeWidth={2} />
        <SvgText x={0} y={126} fill={c.muted} fontSize={10}>
          Day 1
        </SvgText>
        <SvgText x={300} y={126} textAnchor="end" fill={c.muted} fontSize={10}>
          {`Day ${pace.days}`}
        </SvgText>
      </Svg>
      </View>
      <View style={{ flexDirection: 'row', gap: 14 }}>
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
          <Text style={{ color: c.accentText }}>━ </Text>
          {monthName(pace.month)}
        </Text>
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>┅ {monthName(pace.previousMonth)}</Text>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  hero: { borderRadius: 14, padding: 16, gap: 4, overflow: 'hidden' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: 'rgba(255,255,255,0.14)' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  donutRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 14 },
  legend: { flexGrow: 1, flexBasis: 200, gap: 2 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 8, paddingHorizontal: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
});
