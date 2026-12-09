import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppSwitch } from '~/components/AppSwitch';
import { useConfirm } from '~/components/Confirm';
import { Dropdown } from '~/components/Dropdown';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FUND_NEW, FUND_NONE, choiceFrom, type FundChoice } from '@/lib/budget/fund-link';
import { SHEET, goalMonths, lineSummary, monthlyOf, type SheetKind } from '@/lib/budget/line-sheet';
import type { LineInput } from '@/lib/budget/line-input';
import type { LineView } from '@/lib/budget/view';
import type { FundOption } from '@/lib/funds/cards';
import { FUND_COLORS } from '@/lib/bonuses/colors';
import { formatPesos, money, parsePesos } from '@/lib/domain/money';
import { CardStack } from '~/components/CardStack';
import { MonthInput } from '~/components/DateInput';
import { Field, Input } from '~/components/Sheet';
import { Chip } from '~/components/ui';
import { deleteLine, saveLine } from '~/lib/budgetWrite';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { useStackAccounts } from '~/lib/stack';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

export type Draft = {
  id?: string;
  name: string;
  categoryId: string;
  rule: LineInput['rule'];
  amount: string;
  /** The 2nd cutoff's amount (fixed line on both cutoffs); empty = the same as the first. */
  amountSecond: string;
  /** Reimbursement: how much is paid back each month, the cutoff it lands in, and the day. */
  rbOn: boolean;
  rbAmount: string;
  rbCutoff: 'first' | 'second';
  rbDay: string;
  percent: string;
  cutoff: LineInput['cutoff'];
  accountId: string | null;
  /** The savings fund: '' = not chosen yet, 'none', 'new' or a fund id. */
  fund: string;
  fundName: string;
  fundCap: string;
  startsOn: string;
  endsOn: string;
  isDraft: boolean;
  countsToDaily: boolean;
  kind: LineInput['kind'];
};

export const draftOf = (l: LineView, funds: readonly { id: string }[]): Draft => ({
  id: l.id,
  name: l.name,
  categoryId: l.categoryId,
  rule: l.rule,
  amount: l.fixed === null ? '' : formatPesos(l.fixed, { symbol: false }),
  amountSecond: l.fixedSecond === null ? '' : formatPesos(l.fixedSecond, { symbol: false }),
  rbOn: !!l.reimburse,
  rbAmount: l.reimburse ? formatPesos(l.reimburse.amount, { symbol: false }) : '',
  rbCutoff: l.reimburse?.cutoff ?? 'first',
  rbDay: l.reimburse?.day ? String(l.reimburse.day) : '',
  percent: l.pctBp === null ? '' : String(l.pctBp / 100),
  cutoff: l.cutoff,
  accountId: l.accountId,
  // A line whose fund was removed reads as having none.
  fund: funds.some((f) => f.id === l.fundId) ? l.fundId! : FUND_NONE,
  fundName: '',
  fundCap: '',
  startsOn: l.startsOn ?? '',
  endsOn: l.endsOn ?? '',
  isDraft: l.isDraft,
  countsToDaily: l.countsToDaily,
  kind: l.kind,
});

export const blankDraft = (sheet: SheetKind, categoryId: string): Draft => ({
  name: '', categoryId, rule: 'fixed', amount: '', amountSecond: '', rbOn: false, rbAmount: '', rbCutoff: 'first', rbDay: '', percent: '', cutoff: 'both', accountId: null, fund: '', fundName: '', fundCap: '', startsOn: '', endsOn: '', isDraft: false, countsToDaily: sheet === 'wants', kind: 'normal',
});

/** The editor's fields become the shape the shared validator checks. Typed pesos and percents are converted here. */
function toInput(d: Draft): object {
  const pesos = d.amount.trim() === '' ? undefined : parsePesos(d.amount.trim());
  const pct = d.percent.trim() === '' ? NaN : Math.round(Number(d.percent) * 100);
  // Typed amounts that cannot be read are passed on as text so the shared validator says what is wrong.
  const second = d.amountSecond.trim() === '' ? null : (parsePesos(d.amountSecond.trim()) ?? 'x');
  const rb = !d.rbOn || d.rbAmount.trim() === '' ? null : (parsePesos(d.rbAmount.trim()) ?? 'x');
  const rbDay = d.rbDay.trim() === '' ? null : Number(d.rbDay);
  return {
    id: d.id,
    name: d.name,
    categoryId: d.categoryId,
    rule: d.rule,
    amount: d.rule === 'fixed' ? (pesos ?? null) : null,
    amountSecond: d.rule === 'fixed' && d.cutoff === 'both' ? second : null,
    reimburse: rb === null || rb === 0 ? null : { amount: rb, cutoff: d.rbCutoff, day: rbDay },
    pctBp: d.rule === 'pct' ? (Number.isFinite(pct) ? pct : null) : null,
    cutoff: d.cutoff,
    accountId: d.accountId,
    startsOn: d.startsOn.trim() || null,
    endsOn: d.endsOn.trim() || null,
    isDraft: d.isDraft,
    countsToDaily: d.countsToDaily,
    kind: d.rule === 'rest' ? 'normal' : d.kind,
  };
}

/** The sheet for one line. Each main group has its own: it shows that group's categories and only the settings that apply to it. */
export function LineSheet({
  start, sheet, color, categories, accounts, funds, takeHome, planId, onClose, onSaved,
}: {
  start: Draft;
  sheet: SheetKind;
  color: string;
  /** This group's categories only. */
  categories: { id: string; name: string }[];
  accounts: { id: string; name: string }[];
  funds: FundOption[];
  takeHome: number;
  /** The plan a new line goes into (null = the normal budget). */
  planId: string | null;
  onClose: () => void;
  /** Gets the words for the toast. */
  onSaved: (message: string) => void;
}) {
  const c = useTheme();
  const ask = useConfirm();
  const insets = useSafeAreaInsets();
  const { hide } = useHide();
  const [d, setD] = useState<Draft>(start);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const cards = useStackAccounts(accounts);
  const words = SHEET[sheet];
  const savings = sheet === 'savings';
  const show = (n: number) => peso(money(n), hide);
  // A setting that is already on stays in reach, so nothing hidden is ever quietly in force.
  const [had] = useState(() => ({ daily: start.countsToDaily, rb: start.rbOn, office: start.kind !== 'normal', rest: start.rule === 'rest' }));
  const [more, setMore] = useState(() => !!(start.startsOn || start.endsOn || start.isDraft || (sheet !== 'essentials' && start.accountId) || (savings && start.rule !== 'fixed') || (sheet !== 'wants' && start.countsToDaily) || (sheet !== 'essentials' && (start.rbOn || start.kind !== 'normal'))));

  const sum = {
    rule: d.rule,
    cutoff: d.cutoff,
    first: parsePesos(d.amount.trim()),
    second: d.amountSecond.trim() === '' ? null : parsePesos(d.amountSecond.trim()),
    percent: Number(d.percent),
    takeHome,
  };
  const summary = lineSummary(sum, show);
  const monthly = monthlyOf(sum);
  const picked = funds.find((f) => f.id === d.fund);
  const goal = d.fund === FUND_NEW ? parsePesos(d.fundCap.trim()) : picked?.target != null ? Math.max(0, picked.target - picked.balance) : undefined;
  const months = savings && monthly && goal ? goalMonths(goal, monthly) : null;
  const into = !savings || d.rule === 'rest' ? '' : d.fund === FUND_NEW ? ' Goes into the new fund.' : picked ? ` Goes into ${picked.name}.` : '';

  async function save() {
    setProblem(null);
    // A savings line says which fund it goes into; any other line has none.
    let fund: FundChoice = { id: null };
    if (savings && d.rule !== 'rest') {
      const cap = d.fundCap.trim() === '' ? null : parsePesos(d.fundCap.trim());
      const choice = d.fund === FUND_NEW && cap === undefined ? { error: "Enter the new fund's goal, like 24,000, or leave it empty." } : choiceFrom(d.fund, d.fundName || d.name, cap ?? null);
      if ('error' in choice) return setProblem(choice.error);
      fund = choice;
    }
    if (d.rbOn && !parsePesos(d.rbAmount.trim())) return setProblem('Enter how much is paid back each month, or turn Paid back to you off.');
    setBusy(true);
    const r = await saveLine(supabase, { ...toInput(d), planId, fund });
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved(`${d.name.trim() || 'The line'} saved.`);
  }

  async function remove() {
    const ok = await ask({ title: `Delete “${d.name.trim() || 'this line'}”?`, message: 'It will leave the budget. Transactions stay; they just lose the link.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    const r = await deleteLine(supabase, d.id!);
    if ('error' in r) setProblem(r.error);
    else onSaved(`${d.name.trim() || 'The line'} deleted.`);
  }

  const hint = (text: string) => <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{text}</Text>;
  const big = (label: string, value: string, onChange: (v: string) => void, unit: '₱' | '%', placeholder = '0.00') => (
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 12 }}>{label}</Text>
      <View style={[s.amount, { borderBottomColor: color }]}>
        {unit === '₱' ? <Text style={[s.unit, { color: c.muted, fontFamily: fonts.display }]}>₱</Text> : null}
        <Input value={value} onChangeText={onChange} keyboardType="decimal-pad" placeholder={placeholder} accessibilityLabel={label} style={[s.bigInput, { backgroundColor: 'transparent', fontFamily: fonts.display }]} />
        {unit === '%' ? <Text style={[s.unit, { color: c.muted, fontFamily: fonts.display }]}>%</Text> : null}
      </View>
    </View>
  );
  const amounts =
    d.rule === 'rest' ? hint('No amount to enter: it takes whatever the other lines leave.')
    : d.rule === 'pct' ? <View style={s.row}>{big('Percent of take-home', d.percent, (v) => set('percent', v), '%', '0')}</View>
    : d.cutoff === 'both' ? (
      <View style={{ gap: 4 }}>
        <View style={s.row}>
          {big('1st cutoff', d.amount, (v) => set('amount', v), '₱')}
          {big('2nd cutoff', d.amountSecond, (v) => set('amountSecond', v), '₱', d.amount || '0.00')}
        </View>
        {hint('Leave the 2nd empty if it is the same as the 1st.')}
      </View>
    ) : <View style={s.row}>{big('Amount', d.amount, (v) => set('amount', v), '₱')}</View>;
  const rulePick = (
    <Field label="How it is set">
      <View style={s.chips}>
        <Chip label="Fixed" on={d.rule === 'fixed'} onPress={() => set('rule', 'fixed')} />
        <Chip label="% of take-home" on={d.rule === 'pct'} onPress={() => set('rule', 'pct')} />
        {sheet !== 'essentials' || had.rest ? <Chip label="What is left" on={d.rule === 'rest'} onPress={() => setD((x) => ({ ...x, rule: 'rest', kind: 'normal' }))} /> : null}
      </View>
    </Field>
  );
  const cutoffPick = (
    <Field label="Which cutoff">
      <View style={s.chips}>
        {([['first', '1st'], ['second', '2nd'], ['both', 'Both']] as const).map(([v, l]) => <Chip key={v} label={l} on={d.cutoff === v} onPress={() => set('cutoff', v)} />)}
      </View>
    </Field>
  );
  const category = (
    <Field label="Category">
      {categories.length > 6 ? (
        <Dropdown showLabel={false} label="Category" value={d.categoryId} options={categories.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => set('categoryId', v as string)} />
      ) : (
        <View style={s.chips}>
          {categories.map((x) => <Chip key={x.id} label={x.name} on={d.categoryId === x.id} onPress={() => set('categoryId', x.id)} />)}
        </View>
      )}
    </Field>
  );
  const account = (label: string) => (
    <CardStack label={label} noneLabel="Nowhere, just a limit" value={d.accountId} onChange={(v) => set('accountId', v || null)} accounts={cards} />
  );
  const toggle = (label: string, note: string, value: boolean, onChange: (v: boolean) => void) => (
    <View style={s.between}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{label}</Text>
        {hint(note)}
      </View>
      <AppSwitch value={value} onValueChange={onChange} label={label} />
    </View>
  );
  const daily = toggle('Counts toward daily spend', 'Safe-to-spend on Now includes it.', d.countsToDaily, (v) => set('countsToDaily', v));
  const officeDay = d.rule === 'rest' ? null : (
    <View style={{ gap: 8 }}>
      {toggle('Office-day cost', 'Commute or food on office days.', d.kind !== 'normal', (v) => set('kind', v ? 'rto' : 'normal'))}
      {d.kind !== 'normal' ? (
        <>
          <View style={s.chips}>
            <Chip label="Usual days" on={d.kind === 'rto'} onPress={() => set('kind', 'rto')} />
            <Chip label="Contingency" on={d.kind === 'rto_contingency'} onPress={() => set('kind', 'rto_contingency')} />
          </View>
          {hint(d.kind === 'rto' ? "Part of the day's budget. Several lines can share it." : "Extra office days are paid from this line's pool. Only one line can be the contingency.")}
        </>
      ) : null}
    </View>
  );
  const paidBack = (
    <View style={{ gap: 8 }}>
      {toggle('Paid back to you', "Someone reimburses this each month. The deposit frees up that cutoff's money.", d.rbOn, (v) => set('rbOn', v))}
      {d.rbOn ? (
        <>
          <Input value={d.rbAmount} onChangeText={(v) => set('rbAmount', v)} keyboardType="decimal-pad" placeholder="Paid back each month, like 2,099" />
          <View style={s.chips}>
            <Chip label="Deposited in the 1st cutoff" on={d.rbCutoff === 'first'} onPress={() => set('rbCutoff', 'first')} />
            <Chip label="Deposited in the 2nd" on={d.rbCutoff === 'second'} onPress={() => set('rbCutoff', 'second')} />
          </View>
          <Input value={d.rbDay} onChangeText={(v) => set('rbDay', v)} keyboardType="number-pad" maxLength={2} placeholder="Deposit day, like 17 (optional)" />
        </>
      ) : null}
    </View>
  );
  const fundCard = (value: string, mark: React.ReactNode, title: string, sub: string) => (
    <Pressable key={value} onPress={() => set('fund', value)} accessibilityRole="button" accessibilityState={{ selected: d.fund === value }} style={[s.fund, { borderColor: d.fund === value ? color : c.line, backgroundColor: d.fund === value ? c.soft : c.surface }]}>
      <View style={s.mark}>{mark}</View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{title}</Text>
        {hint(sub)}
      </View>
    </Pressable>
  );
  const sign = (text: string) => <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 16 }}>{text}</Text>;
  const fundArea = d.rule === 'rest' ? null : (
    <Field label="Which fund is this for?">
      {funds.map((f, i) => fundCard(f.id, <View style={[s.dot, { backgroundColor: f.color ?? FUND_COLORS[i % FUND_COLORS.length] }]} />, f.name, f.target ? `${show(f.balance)} of ${show(f.target)}` : `${show(f.balance)} saved`))}
      {fundCard(FUND_NEW, sign('+'), 'Create a new fund', 'Named after this line')}
      {fundCard(FUND_NONE, sign('–'), 'No fund', 'Shared savings, split by your fund rules')}
      {d.fund === FUND_NEW ? (
        <>
          <Input value={d.fundName} onChangeText={(v) => set('fundName', v)} maxLength={40} placeholder={d.name ? `Fund name (empty = ${d.name})` : 'Fund name'} />
          <Input value={d.fundCap} onChangeText={(v) => set('fundCap', v)} keyboardType="decimal-pad" placeholder="Goal, like 24,000 (optional)" />
        </>
      ) : d.fund !== '' && d.fund !== FUND_NONE ? hint('The same line in your other budgets is linked too, if it has no fund yet.') : null}
    </Field>
  );

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: c.surface, borderColor: c.line }]}>
        <View style={[s.head, { borderTopColor: color, borderBottomColor: c.line }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 20 }}>{d.id ? words.edit : words.add}</Text>
            {hint(words.sub)}
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={[s.close, { backgroundColor: c.soft }]}>
            <Text style={{ color: c.ink, fontSize: 16 }}>✕</Text>
          </Pressable>
        </View>
        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 14, padding: 16 }} keyboardShouldPersistTaps="handled">
          <Field label={words.nameLabel}>
            <Input value={d.name} onChangeText={(v) => set('name', v)} maxLength={60} placeholder={words.example} />
          </Field>
          {savings ? (
            <>
              {amounts}
              {cutoffPick}
              {fundArea}
              {category}
            </>
          ) : (
            <>
              {category}
              {amounts}
              {rulePick}
              {cutoffPick}
            </>
          )}
          {sheet === 'essentials' ? <>{account('Paid from or sent to')}{officeDay}{paidBack}</> : null}
          {sheet === 'wants' ? daily : null}
          <Pressable onPress={() => setMore((x) => !x)} accessibilityRole="button" accessibilityState={{ expanded: more }} style={[s.more, { borderTopColor: c.line }]}>
            <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>More options {more ? '▴' : '▾'}</Text>
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12, flexShrink: 1, textAlign: 'right' }}>{words.more}</Text>
          </Pressable>
          {more ? (
            <>
              {savings ? <>{rulePick}{account('Move it to (optional)')}</> : null}
              {sheet === 'wants' ? account('Send it to (optional)') : null}
              {sheet === 'essentials' ? daily : null}
              {savings && had.daily ? daily : null}
              {sheet !== 'essentials' && had.office ? officeDay : null}
              {sheet !== 'essentials' && had.rb ? paidBack : null}
              <View style={s.row}>
                <View style={{ flex: 1 }}>
                  <Field label="Starts">
                    <MonthInput label="Starts" value={d.startsOn} onChange={(v) => set('startsOn', v)} clearable placeholder="No start" />
                  </Field>
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="Ends">
                    <MonthInput label="Ends" value={d.endsOn} onChange={(v) => set('endsOn', v)} clearable placeholder="No end" />
                  </Field>
                </View>
              </View>
              {toggle('Draft', 'Left out of every total until turned off.', d.isDraft, (v) => set('isDraft', v))}
            </>
          ) : null}
        </ScrollView>
        <View style={[s.foot, { backgroundColor: c.soft, borderTopColor: c.line, paddingBottom: insets.bottom + 14 }]}>
          <Text style={{ color: c.ink, fontFamily: fonts.body, fontSize: 14 }} accessibilityLiveRegion="polite">
            <Text style={{ fontFamily: fonts.bodyBold }}>{summary.strong}</Text>
            {summary.rest}
            {into}
            {months ? ` At this pace the goal takes ${months} month${months === 1 ? '' : 's'}.` : ''}
          </Text>
          {problem ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
          <View style={s.row}>
            <Pressable onPress={save} disabled={busy} accessibilityRole="button" style={[s.btn, { flex: 1, backgroundColor: c.accent, opacity: busy ? 0.6 : 1 }]}>
              <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>{busy ? 'Saving…' : d.id ? 'Save line' : 'Add line'}</Text>
            </Pressable>
            {d.id ? (
              <Pressable onPress={() => void remove()} accessibilityRole="button" style={[s.btn, { backgroundColor: c.errTint }]}>
                <Text style={{ color: c.err, fontFamily: fonts.bodyBold, fontSize: 15 }}>Delete</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { maxHeight: '92%', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 16, borderTopWidth: 4, borderBottomWidth: 1 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  amount: { flexDirection: 'row', alignItems: 'center', gap: 4, borderBottomWidth: 2 },
  unit: { fontSize: 20 },
  bigInput: { flex: 1, minWidth: 0, fontSize: 24, paddingHorizontal: 0, borderWidth: 0 },
  fund: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, minHeight: 56 },
  mark: { width: 14, alignItems: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderTopWidth: 1, minHeight: 48 },
  foot: { borderTopWidth: 1, padding: 16, gap: 10 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
