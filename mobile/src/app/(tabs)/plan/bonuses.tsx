import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { destColors, destKey } from '@/lib/bonuses/colors';
import { loadBonuses } from '@/lib/bonuses/load';
import { bonusCards, yearSummary, type BonusCard } from '@/lib/bonuses/view';
import { loadLending } from '@/lib/lending/load';
import { bonusNotes, draws } from '@/lib/lending/model';
import { money } from '@/lib/domain/money';
import type { BonusRule } from '@/lib/engine/types';
import { EXEMPTION_CAP } from '@/lib/windfall/compute';
import { BonusLineSheet, DestSheet, KIND_PILL, saveSplits, splitsOf, UnplacedSheet } from '~/components/BonusEditSheets';
import { ReceivedSheet, RuleSheet } from '~/components/BonusSheets';
import { HeroEye } from '~/components/HeroEye';
import { MonthStepper } from '~/components/MonthStepper';
import { Amount, Body, Card, Loading, Notice, Screen, Tick } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';
import { useToast } from '~/components/Toast';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ymLabel = (m: string) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

/** A short green button, like the web's small action buttons. */
function GreenBtn({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[s.btn, { backgroundColor: c.tint }]}>
      <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

function Pill({ text }: { text: string }) {
  const c = useTheme();
  return (
    <View style={[s.pill, { backgroundColor: c.tint }]}>
      <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 11 }}>{text}</Text>
    </View>
  );
}

function Row({ left, right, hint }: { left: string; right: React.ReactNode; hint?: string }) {
  const c = useTheme();
  return (
    <View style={s.between}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.body, fontSize: 15 }}>{left}</Text>
        {hint ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{hint}</Text> : null}
      </View>
      {right}
    </View>
  );
}

function CardView({
  card, colors, onLine, onDest, onUnplaced, onReceived, onToggle, lent,
}: {
  /** Money lent or sent from this bonus, and what has come back. */
  lent?: { text: string; amount: number }[];
  card: BonusCard;
  colors: Record<string, string>;
  onLine: () => void;
  onDest: (index: number | null) => void;
  onUnplaced: (left: number) => void;
  onReceived: () => void;
  onToggle: (index: number) => void;
}) {
  const c = useTheme();
  const { hide } = useHide();
  const received = card.status === 'received';
  const usedBefore = EXEMPTION_CAP - card.roomBefore + card.exempt;
  const placed = card.dests.reduce((t, d) => t + d.amount, 0);
  const left = card.net - placed;
  const allPlaced = Math.abs(left) < 50;

  return (
    <Card>
      <Pressable onPress={onLine} accessibilityRole="button" accessibilityLabel={`Edit ${card.name}`} style={s.between}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 17 }}>{card.name}</Text>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
            {ymLabel(card.month)} · {received ? 'received' : `${card.cutoff === 'first' ? '1st' : '2nd'} cutoff`}
          </Text>
        </View>
        <Pill text={card.recurrence === 'once' ? 'One-off' : 'Yearly'} />
      </Pressable>

      {lent?.map((n, i) => (
        <Text key={i} style={{ color: n.amount < 0 ? c.err : c.accentText, fontFamily: fonts.bodyBold, fontSize: 12 }}>
          {n.amount < 0 ? '−' : '+'}{peso(money(Math.abs(n.amount)), hide)} {n.text}
        </Text>
      ))}

      <Row left="Gross" right={<Amount value={card.gross} />} />
      {card.taxFree ? (
        <Row left="Tax (non-taxable)" right={<Amount value={card.tax} />} />
      ) : (
        <>
      <Row left="De minimis" right={<Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>− {peso(card.deMinimis, hide)}</Text>} />
      <Row left="Counts toward the cap" right={<Amount value={card.exempt} />} />
      <View style={[s.track, { backgroundColor: c.soft }]}>
        <View style={{ width: `${Math.min(100, (usedBefore / EXEMPTION_CAP) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: card.over > 0 ? c.gold : c.accent }} />
      </View>
      <Row left="Over the cap, taxed" right={<Text style={{ color: card.tax ? c.gold : c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>− {peso(card.tax, hide)}</Text>} />
        </>
      )}
      <View style={[s.between, { borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }]}>
        <Body bold>Net to you</Body>
        <Amount value={card.net} style={{ color: c.accentText }} />
      </View>
      {received && card.plannedNet !== null ? (
        <Text style={{ color: card.net >= card.plannedNet ? c.accentText : c.gold, fontFamily: fonts.body, fontSize: 13 }}>
          Planned {peso(card.plannedNet, hide)} · got {peso(card.net, hide)} ({peso(money(card.net - card.plannedNet), hide)})
        </Text>
      ) : null}

      <View style={[s.between, { marginTop: 6 }]}>
        <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 16 }}>{received ? 'Where it went' : 'Where it goes'}</Text>
        {!received ? <GreenBtn label="+ Destination" onPress={() => onDest(null)} /> : null}
      </View>
      {card.dests.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>Nothing placed yet.</Text> : null}
      {card.dests.map((d, i) => (
        <View key={`${destKey(d)}-${i}`} style={[s.between, { minHeight: 44 }]}>
          <Pressable disabled={received} onPress={() => onToggle(i)} accessibilityRole="checkbox" accessibilityState={{ checked: d.done || received, disabled: received }} accessibilityLabel={`Mark ${d.name} done`} hitSlop={6}>
            <Tick on={d.done || received} size={22} />
          </Pressable>
          <Pressable disabled={received} onPress={() => onDest(i)} accessibilityRole="button" accessibilityLabel={`Edit ${d.name}`} style={[s.row, { flex: 1, minHeight: 44 }]}>
            <View style={[s.dot, { backgroundColor: colors[destKey(d)] ?? c.muted }]} />
            <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15, flexShrink: 1 }}>{d.name}</Text>
            <Pill text={KIND_PILL[d.kind]} />
          </Pressable>
          <Amount value={d.amount} />
        </View>
      ))}
      {!received ? (
        allPlaced ? (
          <View style={s.between}>
            <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 14 }}>All placed</Text>
            <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 14 }}>{peso(money(Math.round(left)), hide)}</Text>
          </View>
        ) : (
          <Pressable disabled={left < 0} onPress={() => onUnplaced(left)} accessibilityRole="button" accessibilityLabel="Not placed yet, move it" style={[s.between, { minHeight: 44 }]}>
            <Text style={{ color: c.gold, fontFamily: fonts.bodyBold, fontSize: 14 }}>{left > 0 ? 'Not placed yet' : 'Over by'}</Text>
            <View style={s.row}>
              <Text style={{ color: c.gold, fontFamily: fonts.bodyBold, fontSize: 14 }}>{peso(money(Math.round(Math.abs(left))), hide)}</Text>
              {left > 0 ? <Ionicons name="chevron-forward" size={16} color={c.gold} /> : null}
            </View>
          </Pressable>
        )
      ) : null}
      {!received ? (
        <Pressable onPress={onReceived} accessibilityRole="button" style={[s.btn, { alignSelf: 'stretch', alignItems: 'center', backgroundColor: c.accent }]}>
          <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>Mark as received</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}

/** What a rule pays, in a few words. */
function how(r: BonusRule): string {
  if (r.formula === 'base_multiple') return `${+((r.baseMultipleBp ?? 0) / 10_000).toFixed(2)}× base`;
  if (r.formula === 'fixed') return 'a fixed amount';
  return `${+((r.componentNum ?? 0) / 1_000_000).toFixed(2)}% × multiplier`;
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
  const fundList = data ? data.funds.map((f) => ({ id: f.id, name: f.name })) : [];

  const [line, setLine] = useState<{ rule: BonusRule; card: BonusCard | null } | null>(null);
  const [dest, setDest] = useState<{ card: BonusCard; index: number | null } | null>(null);
  const [unplaced, setUnplaced] = useState<{ card: BonusCard; left: number } | null>(null);
  const [received, setReceived] = useState<BonusCard | null>(null);
  const [newRule, setNewRule] = useState<'yearly' | 'one-off' | 'any' | null>(null);
  const done = (message?: string) => {
    setLine(null);
    setDest(null);
    setUnplaced(null);
    setReceived(null);
    setNewRule(null);
    toast(message ?? 'Bonus saved.');
    void reload();
  };

  async function toggle(card: BonusCard, i: number) {
    const splits = splitsOf(card);
    splits[i] = { ...splits[i]!, done: !splits[i]!.done };
    const r = await saveSplits(card, splits);
    if ('error' in r) toast(r.error, 'bad');
    else void reload();
  }

  const yearly = input?.bonusRules.filter((r) => r.recurrence === 'yearly') ?? [];
  const oneOff = input?.bonusRules.filter((r) => r.recurrence === 'once') ?? [];
  const ruleOf = (id: string) => input?.bonusRules.find((r) => r.id === id) ?? null;

  return (
    <Screen
      title="Bonuses"
      heroEye={!!data && hasStart}
      refreshing={refreshing}
      onRefresh={reload}
      action={
        data && hasStart ? (
          <Pressable onPress={() => setNewRule('any')} accessibilityRole="button" accessibilityLabel="Add a bonus" style={[s.btn, { backgroundColor: c.accent, minHeight: 36 }]}>
            <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 13 }}>+ Bonus</Text>
          </Pressable>
        ) : undefined
      }
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!data && !error ? <Loading shape="forecast" /> : null}

      {data ? (
        <>
          <MonthStepper
            label={String(shownYear)}
            prevLabel="Previous year"
            nextLabel="Next year"
            prevDisabled={shownYear <= years[0]!}
            nextDisabled={shownYear >= years[years.length - 1]!}
            onPrev={() => setYear(shownYear - 1)}
            onNext={() => setYear(shownYear + 1)}
          />

          {!hasStart ? (
            <Notice>No salary on file yet. Bonuses follow your pay, so add your salary under Salary first.</Notice>
          ) : (
            <>
              <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
                <Text style={[s.heroLabel, { fontFamily: fonts.bodyBold }]}>BONUS MONEY IN {shownYear}, AFTER TAX</Text>
                <View style={s.between}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Amount value={sum.net} fit style={{ color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 36 }} />
                  </View>
                  <HeroEye />
                </View>
                <Text style={{ color: '#d3efe6', fontFamily: fonts.body, fontSize: 12 }}>
                  {peso(sum.gross, hide)} gross · {peso(sum.tax, hide)} tax · {sum.count} {sum.count === 1 ? 'bonus' : 'bonuses'}
                </Text>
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
                <CardView
                  key={`${card.key}-${card.status}-${card.net}-${card.dests.map((d) => `${d.name}${d.amount}${d.done}`).join(',')}`}
                  card={card}
                  lent={data.lentFrom[card.key]}
                  colors={colors}
                  onLine={() => {
                    const rule = ruleOf(card.ruleId);
                    if (rule) setLine({ rule, card });
                  }}
                  onDest={(index) => setDest({ card, index })}
                  onUnplaced={(left) => setUnplaced({ card, left })}
                  onReceived={() => setReceived(card)}
                  onToggle={(i) => void toggle(card, i)}
                />
              ))}

              <Card>
                <View style={s.between}>
                  <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 16 }}>Yearly rules</Text>
                  <GreenBtn label="+ Yearly" onPress={() => setNewRule('yearly')} />
                </View>
                {yearly.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>No yearly bonuses yet.</Text> : null}
                {yearly.map((r) => (
                  <Pressable key={r.id} onPress={() => setLine({ rule: r, card: null })} accessibilityRole="button" style={[s.between, { minHeight: 52 }]}>
                    <View style={{ flex: 1 }}>
                      <Body bold>{r.name}</Body>
                      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Every {FULL[r.payMonth - 1]} · {how(r)}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={c.muted} />
                  </Pressable>
                ))}
              </Card>

              <Card>
                <View style={s.between}>
                  <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 16 }}>One-off bonuses</Text>
                  <GreenBtn label="+ One-off" onPress={() => setNewRule('one-off')} />
                </View>
                {oneOff.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>No one-off bonuses yet.</Text> : null}
                {oneOff.map((r) => (
                  <Pressable key={r.id} onPress={() => setLine({ rule: r, card: null })} accessibilityRole="button" style={[s.between, { minHeight: 52 }]}>
                    <View style={{ flex: 1 }}>
                      <Body bold>{r.name}</Body>
                      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{r.onceOn ? ymLabel(r.onceOn) : ''}</Text>
                    </View>
                    {r.fixedAmount ? <Amount value={r.fixedAmount} /> : null}
                  </Pressable>
                ))}
              </Card>
            </>
          )}
        </>
      ) : null}
      {data && line ? <BonusLineSheet rule={line.rule} card={line.card} baseMultiplier={input!.assumptions.cipMultiplierNum} onClose={() => setLine(null)} onSaved={done} /> : null}
      {dest ? <DestSheet card={dest.card} index={dest.index} onClose={() => setDest(null)} onSaved={done} /> : null}
      {unplaced ? <UnplacedSheet card={unplaced.card} left={unplaced.left} funds={fundList} onClose={() => setUnplaced(null)} onSaved={done} /> : null}
      {received ? <ReceivedSheet card={received} onClose={() => setReceived(null)} onSaved={done} /> : null}
      {newRule ? <RuleSheet rule={null} kind={newRule === 'any' ? undefined : newRule} onClose={() => setNewRule(null)} onSaved={done} /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: 14, padding: 18, gap: 8 },
  heroLabel: { color: '#bfe9dc', fontSize: 12, letterSpacing: 0.8 },
  stack: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.15)', marginTop: 6 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btn: { minHeight: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
});
