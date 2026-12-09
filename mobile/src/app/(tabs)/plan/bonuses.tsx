import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { destColors, destKey } from '@/lib/bonuses/colors';
import { loadBonuses } from '@/lib/bonuses/load';
import { bonusCards, yearSummary, type BonusCard } from '@/lib/bonuses/view';
import { loadLending } from '@/lib/lending/load';
import { bonusNotes, draws } from '@/lib/lending/model';
import { money } from '@/lib/domain/money';
import type { BonusRule } from '@/lib/engine/types';
import { EXEMPTION_CAP } from '@/lib/windfall/compute';
import { EditBonusSheet, ReceivedSheet, RuleSheet } from '~/components/BonusSheets';
import { Amount, Body, Card, Chip, Loading, Notice, Screen, Tick } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';
import { useToast } from '~/components/Toast';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymLabel = (m: string) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

function Row({ left, right, hint, strong }: { left: string; right: React.ReactNode; hint?: string; strong?: boolean }) {
  const c = useTheme();
  return (
    <View style={s.between}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: strong ? c.ink : c.ink, fontFamily: strong ? fonts.bodyBold : fonts.body, fontSize: 15 }}>{left}</Text>
        {hint ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{hint}</Text> : null}
      </View>
      {right}
    </View>
  );
}

function CardView({
  card, colors, onEdit, onReceived, lent,
}: {
  /** Money lent or sent from this bonus, and what has come back. */
  lent?: { text: string; amount: number }[];
  card: BonusCard;
  colors: Record<string, string>;
  onEdit: () => void;
  onReceived: () => void;
}) {
  const c = useTheme();
  const { hide } = useHide();
  const [open, setOpen] = useState(card.status !== 'received');
  const received = card.status === 'received';
  const usedBefore = EXEMPTION_CAP - card.roomBefore + card.exempt;
  const placed = card.dests.reduce((t, d) => t + d.amount, 0);
  const left = card.net - placed;
  const allPlaced = Math.abs(left) < 50;

  return (
    <Card>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={s.between}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 17 }}>{card.name}</Text>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
            {ymLabel(card.month)} · {received ? 'received' : `lands in the ${card.cutoff === 'first' ? '1st' : '2nd'} cutoff · ${card.recurrence === 'once' ? 'one-off' : 'yearly'} · planned`}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Amount value={card.net} style={{ fontSize: 16 }} />
          <Text style={{ color: allPlaced ? c.accentText : c.gold, fontFamily: fonts.bodyBold, fontSize: 11 }}>{allPlaced ? 'All placed' : 'Not placed'}</Text>
        </View>
      </Pressable>

      {lent?.map((n, i) => (
        <Text key={i} style={{ color: n.amount < 0 ? c.err : c.accentText, fontFamily: fonts.bodyBold, fontSize: 12 }}>
          {n.amount < 0 ? '−' : '+'}{peso(money(Math.abs(n.amount)), hide)} {n.text}
        </Text>
      ))}

      {open ? (
        <>
          <Row left="Gross" right={<Amount value={card.gross} />} />
          <Row left="De minimis" right={<Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>− {peso(card.deMinimis, hide)}</Text>} />
          <Row
            left="Counts toward the cap"
            right={<Amount value={card.exempt} />}
          />
          <View style={[s.track, { backgroundColor: c.soft }]}>
            <View style={{ width: `${Math.min(100, (usedBefore / EXEMPTION_CAP) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: card.over > 0 ? c.gold : c.accent }} />
          </View>
          <Row
            left="Over the cap, taxed"
           
            right={<Text style={{ color: card.tax ? c.gold : c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>− {peso(card.tax, hide)}</Text>}
          />
          <View style={[s.between, { borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }]}>
            <Body bold>Net to you</Body>
            <Amount value={card.net} style={{ color: c.accentText }} />
          </View>
          {received && card.plannedNet !== null ? (
            <Text style={{ color: card.net >= card.plannedNet ? c.accentText : c.gold, fontFamily: fonts.body, fontSize: 13 }}>
              Planned {peso(card.plannedNet, hide)} · got {peso(card.net, hide)} ({peso(money(card.net - card.plannedNet), hide)})
            </Text>
          ) : null}

          <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 16, marginTop: 6 }}>{received ? 'Where it went' : 'Where it goes'}</Text>
          {card.dests.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>Nothing placed yet.</Text> : null}
          {card.dests.map((d, i) => (
            <Pressable
              key={`${destKey(d)}-${i}`}
              disabled={received}
              onPress={onEdit}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: d.done, disabled: received }}
              accessibilityLabel={`Mark ${d.name} done`}
              style={[s.between, { minHeight: 44 }]}
            >
              <View style={[s.row, { flex: 1 }]}>
                <Tick on={d.done || received} size={22} />
                <View style={[s.dot, { backgroundColor: colors[destKey(d)] ?? c.muted }]} />
                <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15, flexShrink: 1 }}>{d.name}</Text>
              </View>
              <Amount value={d.amount} />
            </Pressable>
          ))}
          {!received ? (
            <View style={s.between}>
              <Text style={{ color: allPlaced ? c.accentText : c.gold, fontFamily: fonts.bodyBold, fontSize: 14 }}>{allPlaced ? 'All placed' : left > 0 ? 'Not placed yet' : 'Over by'}</Text>
              <Text style={{ color: allPlaced ? c.accentText : c.gold, fontFamily: fonts.bodyBold, fontSize: 14 }}>{peso(money(Math.round(left)), hide)}</Text>
            </View>
          ) : null}
          <View style={s.row}>
            <Pressable onPress={onEdit} accessibilityRole="button" style={[s.btn, { flex: 1, backgroundColor: c.soft }]}>
              <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>Edit</Text>
            </Pressable>
            {!received ? (
              <Pressable onPress={onReceived} accessibilityRole="button" style={[s.btn, { flex: 1, backgroundColor: c.accent }]}>
                <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 14 }}>Mark received</Text>
              </Pressable>
            ) : null}
          </View>
        </>
      ) : null}
    </Card>
  );
}

export default function Bonuses() {
  const c = useTheme();
  const toast = useToast();
  const { hide } = useHide();
  const { data, error, refreshing, reload } = useLoad(async () => {
    const [bonuses, lending] = await Promise.all([loadBonuses(supabase), loadLending(supabase)]);
    return { ...bonuses, lentFrom: bonusNotes(draws(lending.loans, lending.outside)) };
  });
  const [year, setYear] = useState<number | null>(null);

  const input = data?.salary.input;
  const hasStart = !!input?.events.some((e) => e.kind === 'start');
  const years = data ? Array.from({ length: 6 }, (_, i) => data.thisYear + i) : [];
  const shownYear = data && year !== null && years.includes(year) ? year : (data?.thisYear ?? 0);
  const cards = data && input && hasStart ? bonusCards(shownYear, input, data.saved) : [];
  const sum = yearSummary(cards);
  const total = Math.max(1, sum.net);
  const colors = data ? destColors(data.funds, cards.flatMap((x) => x.dests)) : {};

  const [edit, setEdit] = useState<{ k: 'edit' | 'received'; card: BonusCard } | null>(null);
  const [rule, setRule] = useState<{ rule: BonusRule | null } | null>(null);
  const done = () => {
    setEdit(null);
    setRule(null);
    toast('Bonus saved.');
    void reload();
  };

  return (
    <Screen title="Bonuses" refreshing={refreshing} onRefresh={reload}>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? <Loading shape="forecast" /> : null}

      {data ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {years.map((y) => (
              <Chip key={y} label={`${y}${y === data.thisYear ? ' · this year' : ''}`} on={y === shownYear} onPress={() => setYear(y)} />
            ))}
          </ScrollView>

          {!hasStart ? (
            <Notice>No salary on file yet. Bonuses follow your pay, so add your salary under Salary first.</Notice>
          ) : (
            <>
              <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
                <Text style={[s.heroLabel, { fontFamily: fonts.bodyBold }]}>BONUS MONEY IN {shownYear}, AFTER TAX</Text>
                <Amount value={sum.net} style={{ color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 36 }} />
                {sum.net > 0 ? (
                  <>
                    <View style={s.stack}>
                      {sum.byDest.map((d) => (
                        <View key={d.key} style={{ width: `${(d.amount / total) * 100}%`, backgroundColor: colors[d.key] ?? c.muted }} />
                      ))}
                      {sum.unplaced > 50 ? <View style={{ width: `${(sum.unplaced / total) * 100}%`, backgroundColor: c.gold }} /> : null}
                    </View>
                    {sum.byDest.map((d) => (
                      <View key={d.key} style={s.between}>
                        <View style={s.row}>
                          <View style={[s.dot, { backgroundColor: colors[d.key] ?? c.muted }]} />
                          <Text style={{ color: '#fff', fontFamily: fonts.body, fontSize: 14 }}>{d.name}</Text>
                        </View>
                        <Text style={{ color: '#fff', fontFamily: fonts.bodyBold, fontSize: 14 }}>{peso(d.amount, hide)}</Text>
                      </View>
                    ))}
                    {sum.unplaced > 50 ? (
                      <View style={s.between}>
                        <View style={s.row}>
                          <View style={[s.dot, { backgroundColor: c.gold }]} />
                          <Text style={{ color: '#fff', fontFamily: fonts.body, fontSize: 14 }}>Not placed yet</Text>
                        </View>
                        <Text style={{ color: '#fff', fontFamily: fonts.bodyBold, fontSize: 14 }}>{peso(sum.unplaced, hide)}</Text>
                      </View>
                    ) : null}
                  </>
                ) : null}
              </LinearGradient>

              {cards.length === 0 ? <Notice>No bonuses land in {shownYear}. Add a rule below.</Notice> : null}
              {cards.map((card) => (
                <CardView key={`${card.key}-${card.status}-${card.net}-${card.dests.map((d) => `${d.name}${d.amount}${d.done}`).join(',')}`} card={card} lent={data.lentFrom[card.key]} colors={colors} onEdit={() => setEdit({ k: 'edit', card })} onReceived={() => setEdit({ k: 'received', card })} />
              ))}

              <Card>
                <View style={s.between}>
                  <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 16 }}>Rules</Text>
                  <Pressable onPress={() => setRule({ rule: null })} accessibilityRole="button" style={[s.btn, { backgroundColor: c.accent, minHeight: 36, paddingHorizontal: 14 }]}>
                    <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 13 }}>+ Add</Text>
                  </Pressable>
                </View>
                {input!.bonusRules.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>No bonus rules yet.</Text> : null}
                {input!.bonusRules.map((r) => (
                  <Pressable key={r.id} onPress={() => setRule({ rule: r })} accessibilityRole="button" style={[s.between, { minHeight: 48 }]}>
                    <Body bold>{r.name}</Body>
                    <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>
                      {r.recurrence === 'once' ? 'one-off' : `yearly, ${MON[r.payMonth - 1]}`} ›
                    </Text>
                  </Pressable>
                ))}
              </Card>
            </>
          )}
        </>
      ) : null}
      {data && edit?.k === 'edit' ? <EditBonusSheet card={edit.card} baseMultiplier={input!.assumptions.cipMultiplierNum} onClose={() => setEdit(null)} onSaved={done} /> : null}
      {edit?.k === 'received' ? <ReceivedSheet card={edit.card} onClose={() => setEdit(null)} onSaved={done} /> : null}
      {rule ? <RuleSheet rule={rule.rule} onClose={() => setRule(null)} onSaved={done} /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: 14, padding: 18, gap: 8 },
  heroLabel: { color: '#bfe9dc', fontSize: 12, letterSpacing: 0.8 },
  stack: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.15)', marginTop: 6 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btn: { minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
});
