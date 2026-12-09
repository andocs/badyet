import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { applyMoves, type MovedBudget, type MoveNote } from '@/lib/budget/moves';
import { setReimbursementMark, type ReimbursementStatus } from '@/lib/budget/reimburse';
import { payrollOnLines, withPayroll, type PayrollRow } from '@/lib/budget/payroll';
import { loadBudget, type BudgetData } from '@/lib/budget/load';
import { buildBudgetScreen, monthLabel } from '@/lib/budget/screen';
import { addMonths, type YearMonth } from '@/lib/domain/dates';
import type { PlanSpan } from '@/lib/budget/plans';
import { rangeLabel } from '@/lib/now/format';
import { PlanSheet } from '~/components/PlanSheet';
import { BudgetInfoSheet, PlanMenuSheet } from '~/components/PlanPicker';
import { cutoffText, groupsForCutoff, ruleText, type GroupView, type LineView } from '@/lib/budget/view';
import { sheetKind } from '@/lib/budget/line-sheet';
import { loadFundCards, type FundOption } from '@/lib/funds/cards';
import { LineSheet, blankDraft, draftOf, type Draft } from '~/components/LineSheet';
import { money } from '@/lib/domain/money';
import { BudgetSide } from '~/components/BudgetSide';
import { useToast } from '~/components/Toast';
import { Amount, Body, Card, Chip, Notice, Screen } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

// One colour per budget group in the hero's split bar (bright, since the hero is always dark).
const GROUP_COLORS = ['#34D399', '#7FA8FF', '#F6C453', '#C4A0FF', '#5CD0E6', '#F28BC8'];

function LineRow({ l, fundName, moves, status, onMark, onPress }: { l: LineView; fundName?: string; moves: MoveNote[]; status?: ReimbursementStatus; onMark: (input: MarkInput) => void; onPress: () => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const sub = [ruleText(l), cutoffText(l.cutoff), l.accountName ? `to ${l.accountName}` : null, fundName ? `into ${fundName} fund` : null, l.isDraft ? 'draft' : null].filter(Boolean).join(' · ');
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Edit ${l.name}`} style={s.line}>
      <View style={{ flex: 1 }}>
        <Body bold>{l.name}</Body>
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{sub}</Text>
        {moves.map((n) => (
          <Text key={`${n.text}${n.counted}`} style={{ color: n.amount < 0 ? c.err : c.accentText, fontFamily: fonts.bodyBold, fontSize: 12 }}>
            {n.amount < 0 ? '−' : '+'}
            {peso(money(Math.abs(n.amount)), hide)} {n.text}
            {n.counted ? '' : ' (saved balance)'}
          </Text>
        ))}
        {l.spent ? (
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
            {peso(l.spent.amount, hide)} {l.spent.word}
          </Text>
        ) : null}
        {l.perCutoff && l.cutoff === 'both' && l.perCutoff.first !== l.perCutoff.second ? (
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
            1st {peso(l.perCutoff.first, hide)} · 2nd {peso(l.perCutoff.second, hide)}
          </Text>
        ) : null}
        {status && status.state !== 'expected' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Text style={{ color: status.state === 'received' ? c.accentText : c.gold, fontFamily: fonts.bodyBold, fontSize: 12 }}>
              {status.state === 'received' ? 'Received' : status.state === 'postponed' ? 'Postponed' : 'Waiting for'} {peso(money(status.amount), hide)}
              {status.state === 'postponed' ? ' to next month' : status.carried > 0 ? ' (incl. postponed)' : ''}
            </Text>
            {(status.state === 'waiting'
              ? [['Mark received', true, false], ['Postponed?', false, true]] as const
              : [[status.state === 'received' ? 'Not yet' : 'Undo', false, false]] as const
            ).map(([text, received, postponed]) => (
              <Pressable
                key={text}
                onPress={() => onMark({ lineId: status.lineId, month: status.month, cutoff: status.cutoff, received, postponed })}
                accessibilityRole="button"
                style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, backgroundColor: c.soft }}
              >
                <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 12 }}>{text}</Text>
              </Pressable>
            ))}
          </View>
        ) : l.reimburse ? (
          <Text style={{ color: c.accentText, fontFamily: fonts.body, fontSize: 12 }}>
            paid back {peso(l.reimburse.amount, hide)}
            {l.reimburse.day ? ` on the ${l.reimburse.day}` : ` in the ${l.reimburse.cutoff === 'first' ? '1st' : '2nd'} cutoff`}
          </Text>
        ) : null}
        {l.topUps.length > 0 ? <Text style={{ color: c.accentText, fontFamily: fonts.body, fontSize: 12 }}>includes a raise top-up</Text> : null}
      </View>
      {l.amount !== null ? <Amount value={l.amount} /> : <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>off this month</Text>}
    </Pressable>
  );
}

type MarkInput = { lineId: string; month: string; cutoff: 'first' | 'second'; received: boolean; postponed: boolean };

function Board({ reimbursements, onMark, moved, groups, data, payroll, cut, onEdit, onAdd }: { reimbursements: ReimbursementStatus[]; onMark: (input: MarkInput) => void; moved: MovedBudget; cut: 'first' | 'second' | null; payroll: Record<string, PayrollRow[]>; groups: GroupView[]; data: BudgetData & { fundCards: FundOption[] }; onEdit: (l: LineView) => void; onAdd: (group: GroupView, categoryId: string) => void }) {
  const c = useTheme();
  const { hide } = useHide();
  return (
    <>
      {groups.map((g) => {
        const firstCategory = data.categories.find((x) => x.groupId === g.id)?.id;
        return (
          <Card key={g.id}>
            <View style={s.between}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{g.name}</Text>
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
                  {g.feedsSavings ? 'feeds savings · ' : ''}
                  {Math.round(g.share)}% of take-home
                </Text>
              </View>
              <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 16 }}>{peso(g.total, hide)}</Text>
            </View>
            <View style={[s.track, { backgroundColor: c.soft }]}>
              <View style={{ width: `${g.share}%`, height: 6, borderRadius: 3, backgroundColor: c.accent }} />
            </View>
            {g.lines.map((l) => (
              <LineRow key={l.id} l={l} fundName={g.feedsSavings ? data.fundCards.find((f) => f.id === l.fundId)?.name : undefined} moves={moved.notes[l.id] ?? []} status={reimbursements.find((x) => x.lineId === l.id)} onMark={onMark} onPress={() => onEdit(l)} />
            ))}
            {(moved.rows[g.id] ?? []).map((r) => (
              <View key={r.key} style={[s.between, { minHeight: 44 }]}>
                <View style={{ flex: 1 }}>
                  <Body bold>{r.label}</Body>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
                    {[r.counted ? 'office-day money you moved' : "from a pool's saved balance, not in the total", cutoffText(r.cutoff)].join(' · ')}
                  </Text>
                </View>
                <Text style={{ color: r.amount < 0 ? c.err : c.accentText, fontFamily: fonts.bodyBold, fontSize: 15 }}>
                  {r.amount < 0 ? '−' : '+'}
                  {peso(money(Math.abs(r.amount)), hide)}
                </Text>
              </View>
            ))}
            {(payroll[g.id] ?? []).filter((d) => !cut || d[cut] > 0).map((d) => (
              <View key={`${d.kind}-${d.label}`} style={[s.between, { minHeight: 44 }]}>
                <View style={{ flex: 1 }}>
                  <Body bold>{d.label}</Body>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{['from your payslip', cutoffText(d.cutoff)].join(' · ')}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 15 }}>{peso(money(cut ? d[cut] : d.amount), hide)}</Text>
                  {!cut && d.cutoff === 'both' && d.first !== d.second ? (
                    <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>1st {peso(money(d.first), hide)} · 2nd {peso(money(d.second), hide)}</Text>
                  ) : null}
                </View>
              </View>
            ))}
            {firstCategory ? (
              <Pressable onPress={() => onAdd(g, firstCategory)} accessibilityRole="button" style={[s.add, { backgroundColor: c.soft }]}>
                <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>+ Add a line to {g.name}</Text>
              </Pressable>
            ) : null}
          </Card>
        );
      })}
    </>
  );
}

export default function Budget() {
  const c = useTheme();
  const { hide } = useHide();
  const toast = useToast();
  const { data, error, refreshing, reload } = useLoad(async () => {
    const [budget, fundCards] = await Promise.all([loadBudget(supabase), loadFundCards(supabase)]);
    return { ...budget, fundCards };
  });
  const [month, setMonth] = useState<string | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  // The whole month, or one cutoff of it.
  const [cut, setCut] = useState<'first' | 'second' | null>(null);

  const fut = !!data && month !== null && month !== data.period.month;
  // Which budget the board shows: undefined = the one in force this cutoff, null = the normal one, else a plan's id.
  const [plan, setPlan] = useState<string | null | undefined>(undefined);
  // Making or changing a plan: 'new', the plan being edited, or nothing.
  const [planEdit, setPlanEdit] = useState<'new' | PlanSpan | null>(null);
  const screen = data ? buildBudgetScreen(data, { fut, month, plan }) : null;
  const [menu, setMenu] = useState(false);
  const [info, setInfo] = useState(false);
  const selectedPlan = screen?.plan.list.find((p) => p.id === screen.plan.selected) ?? null;
  // The hero counts what the payslip takes in both the total and the fixed amount.
  const take = money((screen?.takeHome ?? 0) + (screen?.payrollTotal ?? 0));
  const fixed = money((screen?.fixed ?? 0) + (screen?.payrollTotal ?? 0));
  const share = (v: number) => (take > 0 ? Math.round((v / take) * 100) : 0);
  // The same group totals as the board below (whole month), as shares of the whole pay.
  const heroGroups = screen?.shown ? withPayroll(applyMoves(screen.groups, screen.moves, null).groups, payrollOnLines(screen.shown.pay, screen.groups), screen.takeHome, null) : [];
  const parts = screen
    ? [
        ...heroGroups.map((g, i) => ({ key: g.id, name: g.name, amount: g.total as number, color: GROUP_COLORS[i % GROUP_COLORS.length]! as string | null })),
        { key: 'free', name: 'Not assigned', amount: screen.unassigned as number, color: null as string | null },
      ].filter((p) => p.amount > 0)
    : [];

  return (
    <Screen
      title="Budget"
      refreshing={refreshing}
      onRefresh={reload}
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? <Notice>Loading…</Notice> : null}

      {data && screen ? (
        <>
          <Card>
            <View style={s.between}>
              <Pressable onPress={() => setMonth(addMonths(screen.month as YearMonth, -1))} accessibilityRole="button" accessibilityLabel="Previous month" style={s.yearBtn}>
                <Text style={{ color: c.ink, fontSize: 20 }}>‹</Text>
              </Pressable>
              <View style={{ alignItems: 'center' }}>
                <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{monthLabel(screen.month)}</Text>
                {!fut ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>this month</Text> : null}
              </View>
              <Pressable onPress={() => setMonth(addMonths(screen.month as YearMonth, 1))} accessibilityRole="button" accessibilityLabel="Next month" style={s.yearBtn}>
                <Text style={{ color: c.ink, fontSize: 20 }}>›</Text>
              </Pressable>
            </View>
          </Card>

          {!screen.hasStart || !screen.shown ? (
            <Notice>No salary on file yet. The budget needs your take-home. Add your salary under Salary first.</Notice>
          ) : (
            <>
              <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[s.heroLabel, { fontFamily: fonts.bodyBold, flexShrink: 1 }]}>
                    LEFT OF TAKE-HOME, {monthLabel(screen.shown.month).toUpperCase()}
                    {screen.shown.assumed ? ' (ASSUMED RAISE)' : ''}
                  </Text>
                  {!fut ? (
                    <Pressable onPress={() => setInfo(true)} accessibilityRole="button" accessibilityLabel="About this budget" hitSlop={12} style={s.info}>
                      <Text style={{ color: '#d3efe6', fontFamily: fonts.bodyBold, fontSize: 12 }}>i</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 36 }}>
                  {peso(screen.unassigned, hide)}
                  <Text style={{ color: '#d3efe6', fontFamily: fonts.bodyBold, fontSize: 18 }}> / {peso(take, hide)}</Text>
                </Text>
                {!fut ? (
                  <Pressable onPress={() => setMenu(true)} accessibilityRole="button" accessibilityLabel="Choose budget" style={s.pill}>
                    <Text style={{ color: '#bfe9dc', fontFamily: fonts.body, fontSize: 11 }}>BUDGET</Text>
                    <Text style={{ color: '#fff', fontFamily: fonts.bodyBold, fontSize: 14, flexShrink: 1 }} numberOfLines={1}>{selectedPlan?.name ?? 'Normal budget'}</Text>
                    <Text style={{ color: '#d3efe6', fontSize: 12 }}>▾</Text>
                  </Pressable>
                ) : null}
                <Text style={{ color: '#d3efe6', fontFamily: fonts.body, fontSize: 12 }}>
                  {screen.flag === 'over' ? (
                    <Text style={{ color: c.err, fontFamily: fonts.bodyBold }}>Lines are over take-home</Text>
                  ) : screen.unassigned > 0 ? (
                    'Not assigned to any line yet'
                  ) : (
                    'Every peso is assigned'
                  )}
                  {screen.payrollTotal > 0 ? ` · includes ${peso(screen.payrollTotal, hide)} from your payslip` : ''}
                </Text>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.colSmall}>Fixed lines</Text>
                    <Text style={s.colBig}>{peso(fixed, hide)}</Text>
                    <Text style={s.colSmall}>{share(fixed)}% of take-home</Text>
                  </View>
                  {!fut ? (
                    <View style={{ flex: 1 }}>
                      <Text style={s.colSmall}>Daily pool this cutoff{screen.wantsAdj !== 0 ? ' (incl. pools)' : ''}</Text>
                      <Text style={s.colBig}>{peso(money(screen.shown.budget.dailyPool[data.period.which === 1 ? 'first' : 'second'] + screen.wantsAdj), hide)}</Text>
                      <Text style={s.colSmall}>{rangeLabel(data.period.start, data.period.end)}</Text>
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
                    {parts.map((p) => (
                      <View key={p.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: p.color ?? 'rgba(255,255,255,0.3)' }} />
                        <Text style={{ flex: 1, color: '#d3efe6', fontFamily: fonts.body, fontSize: 12 }}>
                          {p.name} <Text style={{ fontFamily: fonts.bodyBold }}>{share(p.amount)}%</Text>
                        </Text>
                        <Text style={{ color: '#fff', fontFamily: fonts.bodyBold, fontSize: 12 }}>{peso(money(p.amount), hide)}</Text>
                      </View>
                    ))}
                  </>
                ) : null}
              </LinearGradient>

              {screen.flag === 'over' ? (
                <Notice tone="error">Fixed and percent lines are over take-home in {monthLabel(screen.shown.month)}. Trim a line or move a start date.</Notice>
              ) : screen.flag === 'tight' ? (
                <Notice>
                  Tight month: only {peso(screen.rest, hide)} is left over after your fixed and percent lines.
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
              {info ? <BudgetInfoSheet plan={selectedPlan} onClose={() => setInfo(false)} /> : null}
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
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Chip label="Whole month" on={cut === null} onPress={() => setCut(null)} />
                <Chip label="1st cutoff" on={cut === 'first'} onPress={() => setCut('first')} />
                <Chip label="2nd cutoff" on={cut === 'second'} onPress={() => setCut('second')} />
              </View>
              <Board
                moved={applyMoves(cut ? groupsForCutoff(screen.groups, cut, screen.shown.pay[cut].takeHome) : screen.groups, screen.moves, cut)}
                groups={withPayroll(
                  applyMoves(cut ? groupsForCutoff(screen.groups, cut, screen.shown.pay[cut].takeHome) : screen.groups, screen.moves, cut).groups,
                  payrollOnLines(screen.shown.pay, screen.groups),
                  cut ? screen.shown.pay[cut].takeHome : screen.takeHome,
                  cut,
                )}
                cut={cut}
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

              {screen.nowRun ? <BudgetSide data={data} nowRun={screen.nowRun} onChanged={() => void reload()} /> : null}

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
  hero: { borderRadius: 14, padding: 18, gap: 8 },
  info: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: '#bfe9dc', alignItems: 'center', justifyContent: 'center' },
  pill: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' },
  colSmall: { color: '#bfe9dc', fontFamily: fonts.body, fontSize: 12 },
  colBig: { color: '#fff', fontFamily: fonts.bodyBold, fontSize: 16 },
  alloc: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2 },
  heroLabel: { color: '#bfe9dc', fontSize: 12, letterSpacing: 0.8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  yearBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingVertical: 4 },
  add: { minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
