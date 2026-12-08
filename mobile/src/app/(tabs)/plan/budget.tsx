import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { applyMoves, type MovedBudget, type MoveNote } from '@/lib/budget/moves';
import { setReimbursementMark, type ReimbursementStatus } from '@/lib/budget/reimburse';
import { payrollOnLines, withPayroll, type PayrollRow } from '@/lib/budget/payroll';
import { loadBudget, type BudgetData } from '@/lib/budget/load';
import { buildBudgetScreen, monthLabel } from '@/lib/budget/screen';
import { addMonths, type YearMonth } from '@/lib/domain/dates';
import { cutoffRefLabel, type PlanSpan } from '@/lib/budget/plans';
import { PlanSheet } from '~/components/PlanSheet';
import { cutoffText, groupsForCutoff, ruleText, type GroupView, type LineView } from '@/lib/budget/view';
import { sheetKind } from '@/lib/budget/line-sheet';
import { loadFundCards, type FundOption } from '@/lib/funds/cards';
import { LineSheet, blankDraft, draftOf, type Draft } from '~/components/LineSheet';
import { money } from '@/lib/domain/money';
import { BudgetSide } from '~/components/BudgetSide';
import { useToast } from '~/components/Toast';
import { Amount, Body, Card, Chip, Label, Notice, Screen } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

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
            <Notice>No salary on file yet. The budget needs your take-home. Add your salary under Salary and tax first.</Notice>
          ) : (
            <>
              <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
                <Text style={[s.heroLabel, { fontFamily: fonts.bodyBold }]}>
                  LEFT OF TAKE-HOME, {monthLabel(screen.shown.month).toUpperCase()}
                  {screen.shown.assumed ? ' (ASSUMED RAISE)' : ''}
                </Text>
                <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 36 }}>
                  {peso(money(Math.max(0, screen.rest)), hide)}
                  <Text style={{ color: '#d3efe6', fontFamily: fonts.bodyBold, fontSize: 18 }}> / {peso(money(screen.takeHome + screen.payrollTotal), hide)}</Text>
                </Text>
                {screen.payrollTotal > 0 ? (
                  <Text style={{ color: '#d3efe6', fontFamily: fonts.body, fontSize: 12 }}>Includes {peso(screen.payrollTotal, hide)} from your payslip</Text>
                ) : null}
                            </LinearGradient>

              {screen.flag === 'over' ? (
                <Notice tone="error">Fixed and percent lines are over take-home in {monthLabel(screen.shown.month)}. Trim a line or move a start date.</Notice>
              ) : screen.flag === 'tight' ? (
                <Notice>
                  Tight month: only {peso(screen.rest, hide)} left after every line.
                </Notice>
              ) : null}

              {!fut ? (
                <Card>
                  <View style={s.between}>
                    <Label>Budget plans</Label>
                    <Pressable onPress={() => setPlanEdit('new')} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center' }}>
                      <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 13 }}>+ New plan</Text>
                    </Pressable>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <Chip label={`Normal${screen.plan.activeNow === null ? ' · in force' : ''}`} on={screen.plan.selected === null} onPress={() => setPlan(null)} />
                    {screen.plan.list.map((p) => (
                      <Chip key={p.id} label={`${p.name}${screen.plan.activeNow === p.id ? ' · in force' : ''}`} on={screen.plan.selected === p.id} onPress={() => setPlan(p.id)} />
                    ))}
                  </View>
                  <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
                    {(() => {
                      const sel = screen.plan.list.find((p) => p.id === screen.plan.selected);
                      return sel ? `${cutoffRefLabel(sel.from)} to ${cutoffRefLabel(sel.to)}. Changes here only change this plan.` : screen.plan.list.length > 0 ? 'Applies to every cutoff no plan covers.' : 'A plan is a whole budget for a range of cutoffs, such as a trip. It starts as a copy of this one.';
                    })()}
                  </Text>
                  {(() => {
                    const sel = screen.plan.list.find((p) => p.id === screen.plan.selected);
                    return sel ? (
                      <Pressable onPress={() => setPlanEdit(sel)} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center' }}>
                        <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 13 }}>Edit or delete this plan</Text>
                      </Pressable>
                    ) : null;
                  })()}
                </Card>
              ) : null}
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
  heroLabel: { color: '#bfe9dc', fontSize: 12, letterSpacing: 0.8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  yearBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingVertical: 4 },
  add: { minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
