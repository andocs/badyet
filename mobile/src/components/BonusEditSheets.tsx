import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { SplitInput } from '@/lib/bonuses/input';
import { SAVINGS_NAME, type BonusCard, type DestKind } from '@/lib/bonuses/view';
import { formatPesos, money, parsePesos } from '@/lib/domain/money';
import type { BonusRule } from '@/lib/engine/types';
import { useConfirm } from '~/components/Confirm';
import { MonthInput } from '~/components/DateInput';
import { Dropdown } from '~/components/Dropdown';
import { SaveDeleteRow } from '~/components/SaveDeleteRow';
import { Field, Input, Sheet } from '~/components/Sheet';
import { SlideSwitch } from '~/components/SlideSwitch';
import { archiveRule, saveRule } from '~/lib/bonusRules';
import { saveInstance } from '~/lib/bonusesWrite';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useSheetRun, type Result } from '~/lib/useSheetRun';

type Save = (message?: string) => void;

/** The small tag beside a destination: what kind of line it is. */
export const KIND_PILL: Record<DestKind, string> = { fund: 'Fund', gift: 'Gifts', purchase: 'Purchase', debt: 'Debt', wants: 'Wants', account: 'Account' };

/** A card's destinations as the list the server saves. */
export function splitsOf(card: BonusCard): SplitInput[] {
  return card.dests.map((d) => ({ kind: d.kind, targetId: d.targetId, label: d.kind === 'fund' ? null : (d.label ?? d.name), amount: d.amount, done: d.done }));
}

/** Saves a bonus year's destinations (replacing the earlier list). */
export function saveSplits(card: BonusCard, splits: SplitInput[]): Promise<Result> {
  return saveInstance(supabase, { ruleId: card.ruleId, year: card.year, multiplierNum: card.multiplierNum, splits, received: null });
}

const CUTOFFS: { value: 'first' | 'second'; label: string }[] = [{ value: 'first', label: '1st cutoff' }, { value: 'second', label: '2nd cutoff' }];
const picks = [['Low', 0.5], ['Base', 1], ['High', 1.5]] as const;

/** Edit a bonus line: name, month, gross (when it is a typed amount), the cutoff it lands in. Delete removes it from every future plan. */
export function BonusLineSheet({ rule, card, baseMultiplier, onClose, onSaved }: { rule: BonusRule; card: BonusCard | null; baseMultiplier: number; onClose: () => void; onSaved: Save }) {
  const c = useTheme();
  const ask = useConfirm();
  const year = card?.year ?? new Date().getFullYear();
  const [name, setName] = useState(rule.name);
  const [month, setMonth] = useState(rule.recurrence === 'once' ? (rule.onceOn ?? '') : `${year}-${String(rule.payMonth).padStart(2, '0')}`);
  const [fixed, setFixed] = useState(rule.fixedAmount ? formatPesos(rule.fixedAmount, { symbol: false }) : '');
  const [cutoff, setCutoff] = useState<'first' | 'second'>(rule.payslipCutoff);
  const [mult, setMult] = useState<number | null>(card?.multiplierNum ?? null);
  const { problem, busy, run } = useSheetRun(onSaved);
  const isFixed = rule.formula === 'fixed';
  const valueOf = (f: number) => Math.max(1, Math.round(baseMultiplier * f));
  const effective = mult ?? baseMultiplier;
  const pickLabel = picks.find(([, f]) => valueOf(f) === effective)?.[0] ?? 'Base';

  const payload = () => ({
    id: rule.id,
    name,
    recurrence: rule.recurrence,
    kind: rule.kind,
    payMonth: Number(month.slice(5)) || rule.payMonth,
    onceOn: rule.recurrence === 'once' ? month : null,
    cutoff,
    formula: rule.formula,
    baseMultipleBp: rule.baseMultipleBp ?? null,
    eligibleAmount: rule.eligibleAmount ?? null,
    componentNum: rule.componentNum ?? null,
    fixedAmount: isFixed ? (parsePesos(fixed.trim()) ?? null) : null,
    deMinimis: rule.deMinimis,
  });

  const save = () =>
    run(async () => {
      const r = await saveRule(supabase, payload());
      if ('error' in r) return r;
      if (card && rule.kind === 'cip' && mult !== card.multiplierNum) return saveInstance(supabase, { ruleId: card.ruleId, year: card.year, multiplierNum: mult, splits: splitsOf(card), received: null });
      return r;
    }, 'Bonus saved.');

  return (
    <Sheet title={`Edit ${rule.name}`} icon="gift-outline" onClose={onClose}>
      <Field label="Name">
        <Input value={name} onChangeText={setName} maxLength={60} />
      </Field>
      <Field label="Month">
        <MonthInput label="Month" value={month} onChange={setMonth} />
      </Field>
      <Field label="Gross (₱)">
        {isFixed ? (
          <Input value={fixed} onChangeText={setFixed} keyboardType="decimal-pad" />
        ) : (
          <Input value={card ? formatPesos(card.gross, { symbol: false }) : ''} editable={false} />
        )}
        {!isFixed ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Worked out from your pay, so it is not typed here.</Text> : null}
      </Field>
      <Field label="Lands in">
        <Dropdown showLabel={false} label="Lands in" value={cutoff} options={CUTOFFS} onChange={setCutoff} />
      </Field>
      {card && rule.kind === 'cip' ? (
        <Field label="Multiplier">
          <SlideSwitch label="Multiplier" value={pickLabel} options={picks.map(([l]) => ({ value: l, label: l }))} onChange={(l) => setMult(valueOf(picks.find(([x]) => x === l)![1]))} />
        </Field>
      ) : null}
      <SaveDeleteRow
        onSave={save}
        busy={busy}
        problem={problem}
        side={{
          label: 'Delete',
          danger: true,
          onPress: async () => {
            if (await ask({ title: 'Delete this bonus?', goes: 'It leaves every future plan.', stays: 'Years already received keep their history.', confirmLabel: 'Delete', danger: true })) void run(() => archiveRule(supabase, rule.id), 'Bonus deleted.');
          },
        }}
      />
    </Sheet>
  );
}

const PICK_KINDS: Record<string, DestKind> = { Travel: 'purchase', 'Gadget swap': 'purchase', 'Big purchase': 'purchase', 'Extra on a loan': 'debt', 'Treat myself': 'wants' };
const PICKS = Object.keys(PICK_KINDS).map((k) => ({ value: k, label: k }));

/** Add or edit one destination of a bonus: a fund (general savings) or a custom line, with its amount and share. */
export function DestSheet({ card, index, funds, onClose, onSaved }: { card: BonusCard; index: number | null; funds: { id: string; name: string }[]; onClose: () => void; onSaved: Save }) {
  const c = useTheme();
  const ask = useConfirm();
  const d = index === null ? null : (card.dests[index] ?? null);
  const hasFund = card.dests.some((x, i) => x.kind === 'fund' && i !== index);
  const [mode, setMode] = useState<'fund' | 'custom'>(d ? (d.kind === 'fund' ? 'fund' : 'custom') : hasFund ? 'custom' : 'fund');
  const [name, setName] = useState(d && d.kind !== 'fund' ? (d.label ?? d.name) : '');
  const [kind, setKind] = useState<DestKind>(d && d.kind !== 'fund' ? d.kind : 'purchase');
  const [linked, setLinked] = useState<string | null>(d && d.kind !== 'fund' ? d.targetId : null);
  const [amount, setAmount] = useState(d ? formatPesos(d.amount, { symbol: false }) : '');
  const [pct, setPct] = useState(d && card.net > 0 ? String(+((d.amount / card.net) * 100).toFixed(2)) : '');
  const [pick, setPick] = useState<string | null>(null);
  const { problem, setProblem, busy, run } = useSheetRun(onSaved);

  const changeAmount = (t: string) => {
    setAmount(t);
    const v = parsePesos(t.trim());
    setPct(t.trim() !== '' && v !== undefined && card.net > 0 ? String(+((v / card.net) * 100).toFixed(2)) : '');
  };
  const changePct = (t: string) => {
    setPct(t);
    const n = Number(t);
    if (t.trim() !== '' && Number.isFinite(n)) setAmount(formatPesos(money(Math.round((card.net * n) / 100)), { symbol: false }));
  };

  const save = () => {
    const amt = parsePesos(amount.trim());
    if (amount.trim() === '' || amt === undefined) return setProblem('Enter the amount.');
    if (mode === 'fund' && hasFund) return setProblem('General savings is already listed. Change its amount instead.');
    if (mode === 'custom' && !name.trim()) return setProblem('Name this destination.');
    const entry: SplitInput = mode === 'fund' ? { kind: 'fund', targetId: null, label: null, amount: amt, done: d?.done ?? false } : { kind, targetId: linked, label: name.trim(), amount: amt, done: d?.done ?? false };
    const list = splitsOf(card);
    if (index === null) list.push(entry);
    else list[index] = entry;
    void run(() => saveSplits(card, list), 'Destination saved.');
  };

  return (
    <Sheet title={d ? `Edit ${d.name}` : 'Add destination'} icon="gift-outline" onClose={onClose}>
      <SlideSwitch label="Destination type" value={mode} options={[{ value: 'fund', label: 'Fund' }, { value: 'custom', label: 'Custom' }]} onChange={(v) => setMode(v as 'fund' | 'custom')} />
      <Field label="Name">
        {mode === 'fund' ? <Input value={SAVINGS_NAME} editable={false} /> : <Input value={name} onChangeText={setName} maxLength={60} placeholder="Gift, trip, loan…" />}
      </Field>
      {mode === 'custom' ? (
        <Field label="Linked fund (optional)">
          <Dropdown showLabel={false} label="Linked fund" value={linked ?? ''} options={[{ value: '', label: 'None' }, ...funds.map((f) => ({ value: f.id, label: f.name }))]} onChange={(v) => setLinked(v || null)} />
        </Field>
      ) : (
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Fills your funds in priority order; each takes up to its cap.</Text>
      )}
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Field label="Amount (₱)">
            <Input value={amount} onChangeText={changeAmount} keyboardType="decimal-pad" />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="%">
            <Input value={pct} onChangeText={changePct} keyboardType="decimal-pad" />
          </Field>
        </View>
      </View>
      <Field label="Or pick one">
        <Dropdown<string>
          showLabel={false}
          label="Or pick one"
          value={pick}
          placeholder="Pick one"
          options={PICKS}
          onChange={(v) => {
            setPick(v);
            setName(v);
            setKind(PICK_KINDS[v]!);
            setMode('custom');
          }}
        />
      </Field>
      <SaveDeleteRow
        onSave={save}
        busy={busy}
        problem={problem}
        side={
          d && index !== null
            ? {
                label: 'Delete',
                danger: true,
                onPress: async () => {
                  if (await ask({ title: 'Delete this destination?', goes: `${d.name} leaves this bonus.`, confirmLabel: 'Delete', danger: true })) void run(() => saveSplits(card, splitsOf(card).filter((_, i) => i !== index)), 'Destination deleted.');
                },
              }
            : undefined
        }
      />
    </Sheet>
  );
}

/** Money a bonus has not placed yet: move it to general savings or to one fund. */
export function UnplacedSheet({ card, funds, left, onClose, onSaved }: { card: BonusCard; funds: { id: string; name: string }[]; left: number; onClose: () => void; onSaved: Save }) {
  const { hide } = useHide();
  const [to, setTo] = useState('savings');
  const { problem, busy, run } = useSheetRun(onSaved);
  const amt = money(Math.round(left));

  const save = () => {
    const list = splitsOf(card);
    if (to === 'savings') {
      const i = list.findIndex((x) => x.kind === 'fund');
      if (i >= 0) list[i] = { ...list[i]!, amount: list[i]!.amount + amt };
      else list.push({ kind: 'fund', targetId: null, label: null, amount: amt, done: false });
    } else {
      const fund = funds.find((f) => f.id === to);
      if (!fund) return;
      const i = list.findIndex((x) => x.kind === 'purchase' && x.targetId === to);
      if (i >= 0) list[i] = { ...list[i]!, amount: list[i]!.amount + amt };
      else list.push({ kind: 'purchase', targetId: to, label: fund.name, amount: amt, done: false });
    }
    void run(() => saveSplits(card, list), 'Moved.');
  };

  return (
    <Sheet title="Not placed yet" subtitle={peso(amt, hide)} icon="gift-outline" onClose={onClose}>
      <Field label="Move to a fund">
        <Dropdown showLabel={false} label="Move to a fund" value={to} options={[{ value: 'savings', label: 'General savings (down the priority order)' }, ...funds.map((f) => ({ value: f.id, label: f.name }))]} onChange={setTo} />
      </Field>
      <SaveDeleteRow onSave={save} busy={busy} problem={problem} saveLabel="Move" />
    </Sheet>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
});
