import { Pressable, StyleSheet, Text, View, type TextStyle } from 'react-native';
import type { MovedBudget, MoveNote } from '@/lib/budget/moves';
import type { PayrollRow } from '@/lib/budget/payroll';
import type { ReimbursementStatus } from '@/lib/budget/reimburse';
import type { BudgetData } from '@/lib/budget/load';
import { monthLabel } from '@/lib/budget/screen';
import { cutoffText, type GroupView, type LineView } from '@/lib/budget/view';
import { money } from '@/lib/domain/money';
import type { FundOption } from '@/lib/funds/cards';
import { Amount, Bar, Body, Card } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { fonts, useTheme } from '~/lib/theme';

export type MarkInput = { lineId: string; month: string; cutoff: 'first' | 'second'; received: boolean; postponed: boolean };

function Pill({ text, tone }: { text: string; tone?: 'gold' }) {
  const c = useTheme();
  return (
    <View style={[s.pill, { backgroundColor: c.soft }]}>
      <Text style={{ color: tone === 'gold' ? c.gold : c.muted, fontFamily: fonts.bodyBold, fontSize: 11 }}>{text}</Text>
    </View>
  );
}

function LineRow({ l, fundName, month, moves, status, onMark, onPress }: { l: LineView; fundName?: string; month: string; moves: MoveNote[]; status?: ReimbursementStatus; onMark: (input: MarkInput) => void; onPress: () => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const muted: TextStyle = { color: c.muted, fontFamily: fonts.body, fontSize: 12 };
  const sub = [fundName ? `${l.categoryName} → ${fundName}` : l.categoryName, l.accountName ? `→ ${l.accountName}` : null].filter(Boolean).join(' ');
  const starts = l.startsOn && l.startsOn > month ? `starts ${monthLabel(l.startsOn)}` : null;
  const cuts = l.cutoff === 'both' ? [true, true] : [l.cutoff === 'first', l.cutoff === 'second'];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Edit ${l.name}`} style={s.line}>
      <View style={{ flex: 1, gap: 2 }}>
        <Body bold>{l.name}</Body>
        <Text style={muted}>{sub}</Text>
        {l.rule !== 'rest' && l.rule !== 'pct' && !l.countsToDaily && !starts && !l.isDraft ? null : (
          <View style={s.pills}>
            {l.rule === 'rest' ? <Pill text="whatever is left" /> : null}
            {l.rule === 'pct' ? <Pill text={`${(l.pctBp ?? 0) / 100}% of take-home`} /> : null}
            {l.countsToDaily ? <Pill text="daily" /> : null}
            {starts ? <Pill text={starts} tone="gold" /> : null}
            {l.isDraft ? <Pill text="draft" /> : null}
          </View>
        )}
        {moves.map((n) => (
          <Text key={`${n.text}${n.counted}`} style={{ color: n.amount < 0 ? c.err : c.accentText, fontFamily: fonts.bodyBold, fontSize: 12 }}>
            {n.amount < 0 ? '−' : '+'}
            {peso(money(Math.abs(n.amount)), hide)} {n.text}
            {n.counted ? '' : ' (saved balance)'}
          </Text>
        ))}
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
      {l.amount !== null ? (
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Amount value={l.amount} />
          {l.spent ? (
            <Text style={muted}>
              <Amount value={l.spent.amount} style={muted} /> {l.spent.word}
            </Text>
          ) : null}
          <View style={s.pills} accessibilityLabel={`Cutoffs: ${cutoffText(l.cutoff)}`}>
            {cuts.map((on, i) => (
              <View key={i} style={[s.cut, { backgroundColor: on ? c.accent : c.soft }]}>
                <Text style={{ color: on ? c.onAccent : c.muted, fontFamily: fonts.bodyBold, fontSize: 11 }}>{i + 1}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : (
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>off this month</Text>
      )}
    </Pressable>
  );
}

/** The Essentials, Wants and Savings cards: a total, a bar, a summary and the tappable lines. */
export function BudgetBoard({ reimbursements, onMark, moved, groups, data, payroll, cut, month, fut, colors, onEdit, onAdd }: { reimbursements: ReimbursementStatus[]; onMark: (input: MarkInput) => void; moved: MovedBudget; cut: 'first' | 'second' | null; payroll: Record<string, PayrollRow[]>; groups: GroupView[]; data: BudgetData & { fundCards: FundOption[] }; month: string; fut: boolean; colors: string[]; onEdit: (l: LineView) => void; onAdd: (group: GroupView, categoryId: string) => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const muted: TextStyle = { color: c.muted, fontFamily: fonts.body, fontSize: 12 };
  return (
    <>
      {groups.map((g, gi) => {
        const firstCategory = data.categories.find((x) => x.groupId === g.id)?.id;
        const color = colors[gi % colors.length]!;
        return (
          <Card key={g.id} style={{ gap: 10 }}>
            <View style={s.between}>
              <View style={s.title}>
                <View style={[s.dot, { backgroundColor: color }]} />
                <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{g.name}</Text>
              </View>
              <Amount value={g.total} style={{ fontFamily: fonts.display, fontSize: 18 }} />
            </View>
            <Bar fraction={g.share / 100} color={color} />
            <View style={{ gap: 2 }}>
              <Text style={muted}>
                {Math.round(g.share)}% of take-home · {g.lines.length} line{g.lines.length === 1 ? '' : 's'}
              </Text>
              {!fut ? (
                <Text style={muted}>
                  <Amount value={g.spentTotal} style={muted} /> sent or spent so far
                </Text>
              ) : null}
            </View>
            {g.lines.map((l) => (
              <LineRow key={l.id} l={l} month={month} fundName={g.feedsSavings ? data.fundCards.find((f) => f.id === l.fundId)?.name : undefined} moves={moved.notes[l.id] ?? []} status={reimbursements.find((x) => x.lineId === l.id)} onMark={onMark} onPress={() => onEdit(l)} />
            ))}
            {(moved.rows[g.id] ?? []).map((r) => (
              <View key={r.key} style={[s.between, { minHeight: 44 }]}>
                <View style={{ flex: 1 }}>
                  <Body bold>{r.label}</Body>
                  <Text style={muted}>{[r.counted ? 'office-day money you moved' : "from a pool's saved balance, not in the total", cutoffText(r.cutoff)].join(' · ')}</Text>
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
                  <Text style={muted}>{['from your payslip', cutoffText(d.cutoff)].join(' · ')}</Text>
                </View>
                <Amount value={money(cut ? d[cut] : d.amount)} style={{ color: c.muted }} />
              </View>
            ))}
            {firstCategory ? (
              <Pressable onPress={() => onAdd(g, firstCategory)} accessibilityRole="button" style={[s.add, { backgroundColor: c.soft }]}>
                <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>+ Line in {g.name}</Text>
              </Pressable>
            ) : null}
          </Card>
        );
      })}
    </>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 56, paddingVertical: 4 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 },
  pill: { minHeight: 22, borderRadius: 999, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  cut: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  add: { minHeight: 44, borderRadius: 999, paddingHorizontal: 16, alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center' },
});
