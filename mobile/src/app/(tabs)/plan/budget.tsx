import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { PressScale } from '~/components/PressScale';
import { applyMoves } from '@/lib/budget/moves';
import { setReimbursementMark } from '@/lib/budget/reimburse';
import { payrollOnLines, withPayroll } from '@/lib/budget/payroll';
import { loadBudget } from '@/lib/budget/load';
import { buildBudgetScreen, monthLabel } from '@/lib/budget/screen';
import { addMonths, type YearMonth } from '@/lib/domain/dates';
import type { PlanSpan } from '@/lib/budget/plans';
import { monthTitle } from '@/lib/history/months';
import { PlanSheet } from '~/components/PlanSheet';
import { BudgetInfoSheet, PlanMenuSheet } from '~/components/PlanPicker';
import { groupsForCutoff } from '@/lib/budget/view';
import { sheetKind } from '@/lib/budget/line-sheet';
import { loadFundCards } from '@/lib/funds/cards';
import { LineSheet, blankDraft, draftOf, type Draft } from '~/components/LineSheet';
import { money } from '@/lib/domain/money';
import { BudgetBoard } from '~/components/BudgetBoard';
import { BudgetCompareCard, BudgetYearCard } from '~/components/BudgetFuture';
import { BudgetMonthBar, BudgetMonthSheet } from '~/components/BudgetMonthSheet';
import { BudgetSide } from '~/components/BudgetSide';
import { MonthStepper } from '~/components/MonthStepper';
import { SlideSwitch } from '~/components/SlideSwitch';
import { useToast } from '~/components/Toast';
import { Amount, Notice, Screen } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

// One colour per budget group (bright, since the hero is always dark).
const GROUP_COLORS = ['#34D399', '#7FA8FF', '#F6C453', '#C4A0FF', '#5CD0E6', '#F28BC8'];

export default function Budget() {
  const c = useTheme();
  const { hide, toggle } = useHide();
  const toast = useToast();
  const { data, error, refreshing, reload } = useLoad(async () => {
    const [budget, fundCards] = await Promise.all([loadBudget(supabase), loadFundCards(supabase)]);
    return { ...budget, fundCards };
  });
  // This month (with the month stepper) or Future years (with the year stepper).
  const [view, setView] = useState<'month' | 'years'>('month');
  const [month, setMonth] = useState<string | null>(null);
  const [fyMonth, setFyMonth] = useState<string | null>(null);
  const [cmp, setCmp] = useState(false);
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState<Draft | null>(null);
  // The whole month, or one cutoff of it.
  const [cut, setCut] = useState<'first' | 'second' | null>(null);

  const years = view === 'years';
  const fut = !!data && (years || (month !== null && month !== data.period.month));
  // Which budget the board shows: undefined = the one in force this cutoff, null = the normal one, else a plan's id.
  const [plan, setPlan] = useState<string | null | undefined>(undefined);
  // Making or changing a plan: 'new', the plan being edited, or nothing.
  const [planEdit, setPlanEdit] = useState<'new' | PlanSpan | null>(null);
  const screen = data ? buildBudgetScreen(data, { fut, month: years ? fyMonth : month, compare: years && cmp, plan }) : null;
  const [menu, setMenu] = useState(false);
  const [info, setInfo] = useState(false);
  const selectedPlan = screen?.plan.list.find((p) => p.id === screen.plan.selected) ?? null;
  // The hero counts what the payslip takes in both the total and the fixed amount.
  const take = money((screen?.takeHome ?? 0) + (screen?.payrollTotal ?? 0));
  const fixed = money((screen?.fixed ?? 0) + (screen?.payrollTotal ?? 0));
  const share = (v: number) => (take > 0 ? Math.round((v / take) * 100) : 0);
  const showCut = years ? null : cut;
  // The same group totals as the board below (whole month), as shares of the whole pay.
  const heroGroups = screen?.shown ? withPayroll(applyMoves(screen.groups, screen.moves, null).groups, payrollOnLines(screen.shown.pay, screen.groups), screen.takeHome, null) : [];
  const parts = screen
    ? [
        ...heroGroups.map((g, i) => ({ key: g.id, name: g.name, amount: g.total as number, color: GROUP_COLORS[i % GROUP_COLORS.length]! as string | null })),
        { key: 'free', name: 'Not assigned', amount: screen.unassigned as number, color: null as string | null },
      ].filter((p) => p.amount > 0)
    : [];
  const hasHero = !!screen && screen.hasStart && !!screen.shown;
  const now = data?.period.which === 1 ? 'first' : 'second';
  const cutLabel = (v: 'first' | 'second') => `${v === 'first' ? '1st' : '2nd'} ${!fut && now === v ? '(now)' : 'cutoff'}`;

  const eye = (
    <Pressable onPress={toggle} accessibilityRole="switch" accessibilityState={{ checked: hide }} accessibilityLabel="Hide amounts" hitSlop={8} style={[s.eye, { backgroundColor: hide ? c.accent : 'rgba(255,255,255,0.18)' }]}>
      <Ionicons name={hide ? 'eye-off-outline' : 'eye-outline'} size={18} color={hide ? c.onAccent : '#fff'} />
    </Pressable>
  );

  return (
    <Screen
      title="Budget"
      heroEye={hasHero}
      refreshing={refreshing}
      onRefresh={reload}
    >
      <View style={{ width: '100%' }}>
        <SlideSwitch label="Budget view" value={view} onChange={(v) => setView(v as 'month' | 'years')} options={[{ value: 'month', label: 'This month' }, { value: 'years', label: 'Future years' }]} />
      </View>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? <Notice>Loading…</Notice> : null}

      {data && screen ? (
        <>
          {years ? (
            <MonthStepper
              label={String(screen.year)}
              prevLabel="Previous year"
              nextLabel="Next year"
              prevDisabled={screen.year <= Number(data.salary.thisMonth.slice(0, 4))}
              nextDisabled={screen.year >= Number(data.salary.thisMonth.slice(0, 4)) + 5}
              onPrev={() => setFyMonth(`${screen.year - 1}-${screen.month.slice(5)}`)}
              onNext={() => setFyMonth(`${screen.year + 1}-${screen.month.slice(5)}`)}
            />
          ) : (
            <BudgetMonthBar
              label={monthTitle(screen.month as YearMonth)}
              onPrev={() => setMonth(addMonths(screen.month as YearMonth, -1))}
              onNext={() => setMonth(addMonths(screen.month as YearMonth, 1))}
              onOpen={() => setPicker(true)}
            />
          )}
          {picker ? (
            <BudgetMonthSheet
              value={screen.month}
              onPick={(v) => {
                setMonth(v);
                setPicker(false);
              }}
              onClose={() => setPicker(false)}
            />
          ) : null}

          {years && screen.yearRun ? (
            <BudgetYearCard
              year={screen.year}
              run={cmp && screen.yearWithout ? screen.yearWithout : screen.yearRun}
              selected={screen.month}
              onPick={setFyMonth}
              data={data}
              colors={GROUP_COLORS}
              cmp={cmp}
              onCmp={setCmp}
            />
          ) : null}

          {!screen.hasStart || !screen.shown ? (
            <Notice>No salary on file yet. The budget needs your take-home. Add your salary under Salary first.</Notice>
          ) : (
            <>
              <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
                {!years ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    {!fut ? (
                      <PressScale onPress={() => setMenu(true)} accessibilityRole="button" accessibilityLabel="Choose budget" style={{ flexShrink: 1 }} innerStyle={s.pill}>
                        <Text style={{ color: '#bfe9dc', fontFamily: fonts.body, fontSize: 11, letterSpacing: 0.6 }}>BUDGET</Text>
                        <Text style={{ color: '#fff', fontFamily: fonts.bodyBold, fontSize: 14, flexShrink: 1 }} numberOfLines={1}>{selectedPlan?.name ?? 'Normal budget'}</Text>
                        <Ionicons name="chevron-down" size={14} color="#d3efe6" />
                      </PressScale>
                    ) : (
                      <View />
                    )}
                    <Pressable onPress={() => setInfo(true)} accessibilityRole="button" accessibilityLabel="About this budget" hitSlop={12}>
                      <Ionicons name="information-circle-outline" size={24} color="#bfe9dc" />
                    </Pressable>
                  </View>
                ) : null}
                <Text style={[s.heroLabel, { fontFamily: fonts.bodyBold }]}>
                  LEFT OF TAKE-HOME, {monthLabel(screen.shown.month).toUpperCase()}
                  {screen.shown.assumed ? ' (ASSUMED RAISE)' : ''}
                </Text>
                <View style={s.between}>
                  <Text style={{ flex: 1 }}>
                    <Amount value={screen.unassigned} style={{ color: '#fff', fontFamily: fonts.display, fontSize: years ? 24 : 27, lineHeight: 34 }} />
                    <Text style={{ color: '#d3efe6', fontFamily: fonts.bodyBold, fontSize: years ? 20 : 21 }}> / </Text>
                    <Amount value={take} style={{ color: '#d3efe6', fontFamily: fonts.bodyBold, fontSize: years ? 20 : 21 }} />
                  </Text>
                  {eye}
                </View>
                {!years ? (
                  <>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      <View style={s.chip}>
                        <Text style={s.chipText}>
                          Fixed lines <Amount value={fixed} style={s.chipText} /> · {share(fixed)}%
                        </Text>
                      </View>
                      {!fut ? (
                        <View style={s.chip}>
                          <Text style={s.chipText}>
                            Daily pool <Amount value={money(screen.shown.budget.dailyPool[now] + screen.wantsAdj)} style={s.chipText} />
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    {parts.length > 0 ? (
                      <>
                        <View style={s.alloc}>
                          {parts.map((p) => (
                            <View key={p.key} style={{ flex: p.amount, backgroundColor: p.color ?? 'rgba(255,255,255,0.22)', borderWidth: p.color ? 0 : 1, borderColor: 'rgba(255,255,255,0.5)', borderStyle: 'dashed' }} />
                          ))}
                        </View>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
                          {parts.map((p) => (
                            <View key={p.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: p.color ?? 'rgba(255,255,255,0.3)' }} />
                              <Text style={{ color: '#e8f4ee', fontFamily: fonts.body, fontSize: 12 }}>
                                {p.name} {share(p.amount)}%
                              </Text>
                            </View>
                          ))}
                        </View>
                      </>
                    ) : null}
                  </>
                ) : null}
              </LinearGradient>

              {years && cmp ? <BudgetCompareCard shown={screen.shown} without={screen.yearWithout?.find((m) => m.month === screen.month) ?? null} /> : null}

              {screen.flag === 'over' ? (
                <Notice tone="error">Fixed and percent lines are over take-home in {monthLabel(screen.shown.month)}. Trim a line or move a start date.</Notice>
              ) : screen.flag === 'tight' ? (
                <Notice>
                  Tight month: only <Amount value={screen.rest} style={{ fontSize: 15 }} /> is left over after your fixed and percent lines.
                </Notice>
              ) : null}

              {menu ? (
                <PlanMenuSheet
                  plans={screen.plan.list}
                  selected={screen.plan.selected}
                  activeNow={screen.plan.activeNow}
                  onChoose={(id) => {
                    setPlan(id);
                    setMenu(false);
                  }}
                  onEdit={(p) => {
                    setMenu(false);
                    setPlanEdit(p);
                  }}
                  onNew={() => {
                    setMenu(false);
                    setPlanEdit('new');
                  }}
                  onDeleted={(id) => {
                    setMenu(false);
                    toast('Plan deleted.');
                    if (screen.plan.selected === id) setPlan(null);
                    void reload();
                  }}
                  onClose={() => setMenu(false)}
                />
              ) : null}
              {info ? <BudgetInfoSheet plan={selectedPlan} state={screen.flag === 'over' ? 'over' : screen.unassigned > 0 ? 'open' : 'assigned'} payrollTotal={screen.payrollTotal} onClose={() => setInfo(false)} /> : null}
              {planEdit ? (
                <PlanSheet
                  plan={planEdit === 'new' ? null : planEdit}
                  thisMonth={data.salary.thisMonth}
                  onClose={() => setPlanEdit(null)}
                  onSaved={(id) => {
                    toast(id === null && planEdit !== 'new' ? 'Plan deleted.' : 'Plan saved.');
                    setPlanEdit(null);
                    setPlan(id ?? null);
                    void reload();
                  }}
                />
              ) : null}

              {!years ? (
                <SlideSwitch
                  label="Cutoff"
                  value={cut ?? 'both'}
                  onChange={(v) => setCut(v === 'both' ? null : (v as 'first' | 'second'))}
                  options={[{ value: 'both', label: 'Both' }, { value: 'first', label: cutLabel('first') }, { value: 'second', label: cutLabel('second') }]}
                />
              ) : null}
              <BudgetBoard
                moved={applyMoves(showCut ? groupsForCutoff(screen.groups, showCut, screen.shown.pay[showCut].takeHome) : screen.groups, screen.moves, showCut)}
                groups={withPayroll(
                  applyMoves(showCut ? groupsForCutoff(screen.groups, showCut, screen.shown.pay[showCut].takeHome) : screen.groups, screen.moves, showCut).groups,
                  payrollOnLines(screen.shown.pay, screen.groups),
                  showCut ? screen.shown.pay[showCut].takeHome : screen.takeHome,
                  showCut,
                )}
                cut={showCut}
                month={screen.shown.month}
                fut={fut}
                colors={GROUP_COLORS}
                reimbursements={screen.reimbursements}
                onMark={async (input) => {
                  const r = await setReimbursementMark(supabase, input);
                  if ('error' in r) Alert.alert('Reimbursement', r.error);
                  else void reload();
                }}
                data={data}
                payroll={payrollOnLines(screen.shown.pay, screen.groups)}
                onEdit={(l) => setEditing(draftOf(l, data.fundCards))}
                onAdd={(g, cat) => setEditing(blankDraft(sheetKind(g), cat))}
              />

              {screen.nowRun && !years ? <BudgetSide data={data} nowRun={screen.nowRun} onChanged={() => void reload()} /> : null}

              {screen.topUpRaises.length > 0 ? (
                <Notice>
                  Top-ups come from raises: {screen.topUpRaises.join(', ')}. Change or remove the raise and they follow.
                </Notice>
              ) : null}
            </>
          )}

          {editing && screen
            ? (() => {
                // The line's group decides which sheet it gets, and which categories it offers.
                const groupId = data.categories.find((x) => x.id === editing.categoryId)?.groupId;
                const group = data.groups.find((g) => g.id === groupId);
                const sheet = group ? sheetKind(group) : 'essentials';
                return (
                  <LineSheet
                    start={editing}
                    sheet={sheet}
                    color={sheet === 'savings' ? c.accent : sheet === 'wants' ? c.gold : '#7FA8FF'}
                    categories={data.categories.filter((x) => x.groupId === groupId)}
                    accounts={data.accounts}
                    funds={data.fundCards}
                    takeHome={screen.takeHome}
                    planId={screen.plan.selected}
                    onClose={() => setEditing(null)}
                    onSaved={(message) => {
                      setEditing(null);
                      toast(message);
                      void reload();
                    }}
                  />
                );
              })()
            : null}
        </>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: 14, padding: 18, gap: 10 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' },
  chip: { minHeight: 32, paddingHorizontal: 12, borderRadius: 999, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  chipText: { color: '#fff', fontFamily: fonts.bodyBold, fontSize: 13 },
  alloc: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2 },
  heroLabel: { color: '#bfe9dc', fontSize: 12, letterSpacing: 0.8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  eye: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
