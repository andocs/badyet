import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { DragHandle } from '~/components/DragHandle';
import { useReduceMotion } from '~/lib/motion';
import { fedBy } from '@/lib/budget/fund-link';
import { formatPesos, money } from '@/lib/domain/money';
import { savingsPlanPerCutoff } from '@/lib/engine/payslip';
import { salaryAt } from '@/lib/salary/view';
import type { Fund } from '@/lib/engine/types';
import { loadFunds } from '@/lib/funds/load';
import { FundSheet } from '~/components/FundSheets';
import { SectionTabs } from '~/components/SectionTabs';
import { Amount, Card, Notice, Screen } from '~/components/ui';
import { reorderFunds } from '~/lib/fundsWrite';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';
import { useToast } from '~/components/Toast';

const FUND_COLORS = ['#34D399', '#7FA8FF', '#F6C453', '#C4A0FF', '#5CD0E6', '#F28BC8'];
const RULE: Record<Fund['rule'], string> = { steps: 'In steps', cap: 'Fills to a target', reset: 'Resets every year', fixed: 'Fixed a month' };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function Funds() {
  const c = useTheme();
  const toast = useToast();
  const { hide } = useHide();
  const { data, error, refreshing, reload } = useLoad(() => loadFunds(supabase));
  const [open, setOpen] = useState<{ fund: Fund | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const accounts = data?.budget.accounts ?? [];

  async function move(i: number, d: -1 | 1) {
    if (!data) return;
    const ids = data.funds.map((f) => f.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    setProblem(null);
    const r = await reorderFunds(supabase, ids);
    if ('error' in r) setProblem(r.error);
    else await reload();
  }
  // Drag-to-reorder: `order` is the local order while/after a drag until the saved order reloads.
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const reduce = useReduceMotion();
  const heights = useRef<Record<string, number>>({});
  const shown: Fund[] = data ? (order ? (order.map((id) => data.funds.find((x) => x.id === id)).filter(Boolean) as Fund[]) : data.funds) : [];
  const idsRef = useRef<string[]>([]);
  const shownKey = shown.map((f) => f.id).join();
  useEffect(() => {
    idsRef.current = shownKey ? shownKey.split(',') : [];
  }, [shownKey]);
  const heightOf = (id: string) => heights.current[id] ?? 0;
  const setHeight = (id: string, h: number) => {
    heights.current[id] = h;
  };

  /** Height of the neighbouring row in direction d, or null at the ends. */
  const nbH = (id: string, d: -1 | 1) => {
    const n = idsRef.current[idsRef.current.indexOf(id) + d];
    return n ? (heights.current[n] ?? null) : null;
  };
  const swapBy = (id: string, d: -1 | 1) => {
    const ids = [...idsRef.current];
    const i = ids.indexOf(id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    idsRef.current = ids;
    setOrder(ids);
  };
  async function drop() {
    const ids = idsRef.current;
    if (!data || ids.join() === data.funds.map((f) => f.id).join()) {
      setOrder(null);
      return;
    }
    setProblem(null);
    const r = await reorderFunds(supabase, ids);
    if ('error' in r) setProblem(r.error);
    await reload();
    setOrder(null);
  }
  const done = () => {
    setOpen(null);
    toast('Fund saved.');
    void reload();
  };

  return (
    <Screen title="Savings" refreshing={refreshing} onRefresh={reload} locked={dragging}>
      <SectionTabs current={0} tabs={[{ label: 'Funds', href: '/plan/funds' }, { label: 'Forecast', href: '/plan/forecast' }]} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {!data && !error ? <Notice>Loading…</Notice> : null}
      {data && data.funds.length === 0 ? <Notice>No funds yet. Add one with the button below.</Notice> : null}

      {data && shown.map((f, shownIdx) => {
        const i = data.funds.findIndex((x) => x.id === f.id);
        const color = data.colors.get(f.id) ?? FUND_COLORS[i % FUND_COLORS.length]!;
        const balance = data.fundStart[f.id] ?? money(0);
        const target = f.target ?? null;
        const pct = target && target > 0 ? Math.min(100, (balance / target) * 100) : null;
        // The payroll savings plan: what it adds each month (both cutoffs) to the fund it feeds.
        const settings = data.budget.salary.input.settings;
        const planMonthly = f.id === settings.savingsPlanFundId ? savingsPlanPerCutoff(settings, salaryAt(data.budget.salary.input, data.budget.salary.thisMonth).base) * 2 : 0;
        const bits = [
          planMonthly > 0 ? `+${peso(money(planMonthly), hide)} a month from your payroll savings plan` : null,
          f.maxPerMonth ? `up to ${peso(f.maxPerMonth, hide)} a month` : null,
          f.fixedAmount ? `${peso(f.fixedAmount, hide)} a month` : null,
          f.rule === 'reset' && f.resetMonth ? `resets in ${MON[f.resetMonth - 1]}` : null,
        ].filter(Boolean);
        return (
          <DragRow key={f.id} id={f.id} label={`Reorder ${f.name}, position ${shownIdx + 1} of ${shown.length}`} onStep={(d) => void move(i, d)} onLock={setDragging} heightOf={heightOf} setHeight={setHeight} reduce={reduce} nbH={nbH} swapBy={swapBy} onDrop={() => void drop()}>
                  <Pressable onPress={() => setOpen({ fund: f })} style={{ flex: 1, gap: 8, justifyContent: 'center' }}>
                    <View style={{ gap: 2 }}>
                      <View style={[s.row, { minWidth: 0 }]}>
                        <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 13 }}>{shownIdx + 1}</Text>
                        <View style={[s.dot, { backgroundColor: color }]} />
                        <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.display, fontSize: 16, flexShrink: 1 }}>{f.name}</Text>
                      </View>
                      <Amount value={balance} fit style={{ fontSize: 17 }} />
                    </View>
                    {pct !== null ? (
                      <View style={{ gap: 4 }}>
                        <View style={[s.track, { backgroundColor: c.soft }]}>
                          <View style={{ width: `${pct}%`, height: 8, borderRadius: 4, backgroundColor: color }} />
                        </View>
                        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
                          {Math.round(pct)}% of {peso(target!, hide)}
                        </Text>
                      </View>
                    ) : null}
                    <View>
                      <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{RULE[f.rule]}</Text>
                      {bits.length > 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{bits.join(' · ')}</Text> : null}
                    </View>
                  </Pressable>
                  <View style={{ justifyContent: 'center' }}>
                    <Pressable onPress={() => setOpen({ fund: f })} accessibilityRole="button" accessibilityLabel={`Edit ${f.name}`} style={[s.ib, { backgroundColor: c.soft }]}>
                      <Ionicons name="create-outline" size={20} color={c.ink} />
                    </Pressable>
                  </View>
          </DragRow>
        );
      })}

      {data ? (
        <Pressable onPress={() => setOpen({ fund: null })} accessibilityRole="button" style={[s.add, { backgroundColor: c.accent }]}>
          <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>+ New fund</Text>
        </Pressable>
      ) : null}

      {data && open ? <FundSheet fund={open.fund} fed={open.fund ? fedBy(open.fund.id, data.budget.lines, data.budget.plans, (x) => formatPesos(money(x))) : []} color={open.fund ? (data.colors.get(open.fund.id) ?? null) : null} accounts={accounts} planFund={(() => { const id = data.budget.salary.input.settings.savingsPlanFundId; const f = id ? data.funds.find((x) => x.id === id) : undefined; return f ? { id: f.id, name: f.name } : null; })()} onClose={() => setOpen(null)} onSaved={done} /> : null}
    </Screen>
  );
}

/** Wraps a fund card: measures it, and translates/lifts it while its handle is dragged, swapping order as it passes neighbours. */
function DragRow({ id, label, onStep, onLock, heightOf, setHeight, reduce, nbH, swapBy, onDrop, children }: {
  id: string;
  label: string;
  onStep: (d: -1 | 1) => void;
  onLock: (locked: boolean) => void;
  heightOf: (id: string) => number;
  setHeight: (id: string, h: number) => void;
  reduce: boolean;
  nbH: (id: string, d: -1 | 1) => number | null;
  swapBy: (id: string, d: -1 | 1) => void;
  onDrop: () => void;
  children: ReactNode;
}) {
  const [dy] = useState(() => new Animated.Value(0));
  const [lift] = useState(() => new Animated.Value(0));
  const shift = useRef(0);
  const [active, setActive] = useState(false);
  const latest = useRef({ reduce, nbH, swapBy, onDrop, heightOf });
  useEffect(() => {
    latest.current = { reduce, nbH, swapBy, onDrop, heightOf };
  });

  const drag = {
    onStart: () => {
      shift.current = 0;
      setActive(true);
      onLock(true);
      if (!latest.current.reduce) Animated.timing(lift, { toValue: 1, duration: 120, useNativeDriver: false }).start();
    },
    onMove: (d: number) => {
      const { nbH: h, swapBy: swap, heightOf: own0 } = latest.current;
      const own = own0(id);
      let eff = d - shift.current;
      for (let n = 0; n < 20; n++) {
        const down = h(id, 1);
        const up = h(id, -1);
        if (down !== null && eff > (own + down) / 2) {
          swap(id, 1);
          shift.current += down;
          eff -= down;
        } else if (up !== null && eff < -(own + up) / 2) {
          swap(id, -1);
          shift.current -= up;
          eff += up;
        } else break;
      }
      dy.setValue(eff);
    },
    onEnd: () => {
      const { reduce: r, onDrop: drop } = latest.current;
      Animated.parallel([
        Animated.timing(dy, { toValue: 0, duration: r ? 0 : 120, useNativeDriver: false }),
        Animated.timing(lift, { toValue: 0, duration: r ? 0 : 120, useNativeDriver: false }),
      ]).start(() => {
        setActive(false);
        onLock(false);
        drop();
      });
    },
  };

  return (
    <Animated.View
      onLayout={(e) => {
        setHeight(id, e.nativeEvent.layout.height);
      }}
      style={{
        zIndex: active ? 10 : 0,
        transform: [{ translateY: dy }, { scale: reduce ? 1 : lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.02] }) }],
        shadowColor: '#000',
        shadowOpacity: reduce ? 0 : (lift.interpolate({ inputRange: [0, 1], outputRange: [0, 0.25] }) as unknown as number),
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: reduce ? 0 : (lift.interpolate({ inputRange: [0, 1], outputRange: [0, 8] }) as unknown as number),
      }}
    >
      <Card>
        <View style={[s.row, { alignItems: 'stretch', gap: 4 }]}>
          <DragHandle label={label} onStart={drag.onStart} onMove={drag.onMove} onEnd={drag.onEnd} onStep={onStep} />
          {children}
        </View>
      </Card>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  ib: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  add: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
