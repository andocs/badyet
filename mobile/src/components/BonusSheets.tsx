import { SAVINGS_NAME } from '@/lib/bonuses/view';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useConfirm } from '~/components/Confirm';
import { Dropdown } from '~/components/Dropdown';
import { SaveDeleteRow } from '~/components/SaveDeleteRow';
import { SlideSwitch } from '~/components/SlideSwitch';
import type { BonusCard } from '@/lib/bonuses/view';
import type { SplitInput } from '@/lib/bonuses/input';
import { formatPesos, money, parsePesos } from '@/lib/domain/money';
import { formulaFor } from '@/lib/bonuses/input';
import type { BonusRule } from '@/lib/engine/types';
import { MonthInput } from '~/components/DateInput';
import { Chip } from '~/components/ui';
import { Field, Input, Sheet, SheetActions } from '~/components/Sheet';
import { archiveRule, saveRule } from '~/lib/bonusRules';
import { saveInstance } from '~/lib/bonusesWrite';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

type Result = { ok: true } | { error: string };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function useRun(onSaved: () => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<Result>) => {
    setBusy(true);
    setProblem(null);
    const r = await fn();
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved();
  };
  return { problem, busy, run };
}

interface DestDraft {
  kind: SplitInput['kind'];
  targetId: string | null;
  label: string;
  amount: string;
  done: boolean;
}

/** Where this bonus goes (funds or your own labelled destinations), and the Low/Base/High pick for CIP. */
export function EditBonusSheet({
  card, baseMultiplier, onClose, onSaved,
}: {
  card: BonusCard;
  baseMultiplier: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const c = useTheme();
  const { hide } = useHide();
  const [mult, setMult] = useState<number | null>(card.multiplierNum);
  const [dests, setDests] = useState<DestDraft[]>(
    card.dests.map((d) => ({ kind: d.kind as SplitInput['kind'], targetId: d.targetId, label: d.kind === 'fund' ? '' : (d.label ?? d.name), amount: formatPesos(d.amount, { symbol: false }), done: d.done })),
  );
  const [newLabel, setNewLabel] = useState('');
  const { problem, busy, run } = useRun(onSaved);
  const picks = [['Low', 0.5], ['Base', 1], ['High', 1.5]] as const;
  const effective = mult ?? baseMultiplier;
  const nameOf = (d: DestDraft) => (d.kind === 'fund' ? SAVINGS_NAME : d.label);
  const hasSavings = dests.some((d) => d.kind === 'fund');
  const placed = dests.reduce((t, d) => t + (parsePesos(d.amount.trim()) ?? 0), 0);

  const submit = () =>
    run(() =>
      saveInstance(supabase, {
        ruleId: card.ruleId,
        year: card.year,
        multiplierNum: mult,
        splits: dests.map((d) => ({ kind: d.kind, targetId: d.targetId, label: d.kind === 'fund' ? null : d.label.trim() || null, amount: parsePesos(d.amount.trim()) ?? 0, done: d.done })),
        received: null,
      }),
    );

  return (
    <Sheet title={`Edit ${card.name}`} icon="gift-outline" subtitle="Where this bonus goes" onClose={onClose}>
      {card.kind === 'cip' ? (
        <Field label="Multiplier">
          <View style={s.chips}>
            {picks.map(([l, f]) => {
              const value = Math.max(1, Math.round(baseMultiplier * f));
              return <Chip key={l} label={l} on={effective === value} onPress={() => setMult(value)} />;
            })}
          </View>
        </Field>
      ) : null}
      <Field label="Where it goes">
        {dests.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 14 }}>Nothing placed yet.</Text> : null}
        {dests.map((d, i) => (
          <View key={`${d.kind}-${d.targetId}-${i}`} style={s.line}>
            <View style={s.between}>
              <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15, flex: 1 }}>{nameOf(d)}</Text>
              <Pressable onPress={() => setDests((x) => x.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel={`Remove ${nameOf(d)}`} hitSlop={8}>
                <Text style={{ color: c.muted, fontSize: 20 }}>×</Text>
              </Pressable>
            </View>
            <Input value={d.amount} onChangeText={(t) => setDests((x) => x.map((r, j) => (j === i ? { ...r, amount: t } : r)))} keyboardType="decimal-pad" placeholder="Amount (₱)" />
          </View>
        ))}
      </Field>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>
        Placed {peso(money(placed), hide)} of {peso(card.net, hide)}
      </Text>
      {!hasSavings ? (
        <Field label="Add savings">
          <View style={s.chips}>
            <Chip label={SAVINGS_NAME} on={false} onPress={() => setDests((x) => [...x, { kind: 'fund', targetId: null, label: '', amount: '', done: false }])} />
          </View>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Fills your funds in priority order; each takes up to its cap.</Text>
        </Field>
      ) : null}
      <Field label="Add something else">
        <View style={s.chips}>
          <View style={{ flex: 1, minWidth: 140 }}>
            <Input value={newLabel} onChangeText={setNewLabel} placeholder="Gift, trip, loan…" maxLength={60} />
          </View>
          <Chip
            label="Add"
            on={false}
            onPress={() => {
              if (!newLabel.trim()) return;
              setDests((x) => [...x, { kind: 'purchase', targetId: null, label: newLabel.trim(), amount: '', done: false }]);
              setNewLabel('');
            }}
          />
        </View>
      </Field>
      <SheetActions onClose={onClose} onSave={submit} busy={busy} problem={problem} />
    </Sheet>
  );
}

function Note({ children }: { children: string }) {
  const c = useTheme();
  return <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{children}</Text>;
}

/** What actually arrived. Marks the bonus received; the plan keeps its history. */
export function ReceivedSheet({ card, onClose, onSaved }: { card: BonusCard; onClose: () => void; onSaved: () => void }) {
  const [gross, setGross] = useState(formatPesos(card.gross, { symbol: false }));
  const [dm, setDm] = useState(formatPesos(card.deMinimis, { symbol: false }));
  const [net, setNet] = useState(formatPesos(card.net, { symbol: false }));
  const { problem, busy, run } = useRun(onSaved);
  const splits = card.dests.map((d) => ({ kind: d.kind, targetId: d.targetId, label: d.kind === 'fund' ? null : (d.label ?? d.name), amount: d.amount, done: d.done }));
  return (
    <Sheet title={`${card.name} received`} icon="gift-outline" subtitle="What actually arrived" onClose={onClose}>
      <Field label="Gross (₱)">
        <Input value={gross} onChangeText={setGross} keyboardType="decimal-pad" />
      </Field>
      {card.taxFree ? null : (
        <Field label="De minimis (₱)">
          <Input value={dm} onChangeText={setDm} keyboardType="decimal-pad" />
        </Field>
      )}
      <Field label="Net you got (₱)">
        <Input value={net} onChangeText={setNet} keyboardType="decimal-pad" />
      </Field>
      <SaveDeleteRow
        onSave={() =>
          run(() =>
            saveInstance(supabase, {
              ruleId: card.ruleId,
              year: card.year,
              multiplierNum: card.multiplierNum,
              splits,
              received: { gross: parsePesos(gross.trim()) ?? -1, deMinimis: parsePesos(dm.trim()) ?? -1, net: parsePesos(net.trim()) ?? -1 },
            }),
          )
        }
        busy={busy}
        saveLabel="Mark received"
        problem={problem}
      />
    </Sheet>
  );
}

/** Add or edit a bonus rule (yearly, or a one-off), and archive it. */
export function RuleSheet({ rule, kind: preset, onClose, onSaved }: { rule: BonusRule | null; kind?: 'yearly' | 'one-off'; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(rule?.name ?? '');
  const [recurrence, setRecurrence] = useState<'yearly' | 'once'>(rule?.recurrence ?? (preset === 'one-off' ? 'once' : 'yearly'));
  const [kind, setKind] = useState<BonusRule['kind']>(rule?.kind ?? (preset === 'one-off' ? 'oneoff' : 'custom'));
  const fixedKind = !rule && !!preset;
  const [payMonth, setPayMonth] = useState(rule?.payMonth ?? 12);
  const [onceOn, setOnceOn] = useState(rule?.onceOn ?? '');
  const [cutoff, setCutoff] = useState<'first' | 'second'>(rule?.payslipCutoff ?? 'second');
  const [formula, setFormula] = useState<BonusRule['formula']>(rule ? formulaFor(rule.kind, rule.formula) : 'fixed');
  const [taxable, setTaxable] = useState(rule?.taxable !== false);
  const [months, setMonths] = useState(rule?.baseMultipleBp ? String(rule.baseMultipleBp / 10_000) : '1');
  const [fixed, setFixed] = useState(rule?.fixedAmount ? formatPesos(rule.fixedAmount, { symbol: false }) : '');
  const [eligible, setEligible] = useState(rule?.eligibleAmount ? formatPesos(rule.eligibleAmount, { symbol: false }) : '');
  const [component, setComponent] = useState(rule?.componentNum ? String(rule.componentNum / 1_000_000) : '');
  const [dm, setDm] = useState(rule?.deMinimis ? formatPesos(rule.deMinimis, { symbol: false }) : '');
  const { problem, busy, run } = useRun(onSaved);
  const ask = useConfirm();

  const payload = () => ({
    id: rule?.id,
    name,
    recurrence,
    kind,
    payMonth,
    onceOn: recurrence === 'once' ? onceOn.trim() : null,
    cutoff,
    formula,
    baseMultipleBp: formula === 'base_multiple' ? Math.round(Number(months) * 10_000) : null,
    eligibleAmount: formula === 'eligible_x_component_x_multiplier' ? (parsePesos(eligible.trim()) ?? null) : null,
    componentNum: formula === 'eligible_x_component_x_multiplier' ? Math.round(Number(component) * 1_000_000) : null,
    fixedAmount: formula === 'fixed' ? (parsePesos(fixed.trim()) ?? null) : null,
    deMinimis: kind === 'thirteenth' || !taxable || dm.trim() === '' ? 0 : (parsePesos(dm.trim()) ?? -1),
    taxable: kind === 'thirteenth' || taxable,
  });

  const pickKind = (k: BonusRule['kind']) => {
    setKind(k);
    setFormula((f) => formulaFor(k, f));
  };

  return (
    <Sheet title={rule ? 'Edit bonus' : preset === 'one-off' ? 'One-off bonus' : preset === 'yearly' ? 'Yearly rule' : 'Add a bonus'} icon="gift-outline" subtitle="A yearly or one-off bonus on your pay" onClose={onClose}>
      <Field label="Name">
        <Input value={name} onChangeText={setName} maxLength={60} placeholder="13th month" />
      </Field>
      {fixedKind ? null : (
        <Field label="How often">
          <SlideSwitch
            label="How often"
            value={recurrence}
            onChange={(v) => {
              setRecurrence(v as 'yearly' | 'once');
              // A one-off has no Kind row, as on the web.
              if (v === 'once') pickKind('oneoff');
              else if (kind === 'oneoff') pickKind('custom');
            }}
            options={[{ value: 'yearly', label: 'Yearly' }, { value: 'once', label: 'One-off' }]}
          />
        </Field>
      )}
      {recurrence === 'once' ? null : (
        <Field label="Kind">
          <SlideSwitch
            label="Kind"
            value={kind}
            onChange={(v) => pickKind(v as BonusRule['kind'])}
            options={[{ value: 'thirteenth', label: '13th month' }, { value: 'cip', label: 'CIP' }, { value: 'custom', label: 'Custom' }]}
          />
        </Field>
      )}
      {recurrence === 'once' ? (
        <Field label="Month it lands">
          <MonthInput label="Month it lands" value={onceOn} onChange={setOnceOn} />
        </Field>
      ) : (
        <Field label="Month it lands">
          <Dropdown showLabel={false} label="Month it lands" value={String(payMonth)} options={MON.map((m, i) => ({ value: String(i + 1), label: m }))} onChange={(v) => setPayMonth(Number(v))} />
        </Field>
      )}
      <Field label="On the payslip of">
        <SlideSwitch label="On the payslip of" value={cutoff} onChange={(v) => setCutoff(v as 'first' | 'second')} options={[{ value: 'first', label: '1st' }, { value: 'second', label: '2nd' }]} />
      </Field>
      {kind === 'thirteenth' || kind === 'cip' ? null : (
        <Field label="Worked out as">
          <SlideSwitch
            label="Worked out as"
            value={formula}
            onChange={(v) => setFormula(v as BonusRule['formula'])}
            options={[{ value: 'base_multiple', label: 'Base months' }, { value: 'fixed', label: 'Fixed' }]}
          />
        </Field>
      )}
      {formula === 'base_multiple' ? (
        <Field label="Months of base pay">
          <Input value={months} onChangeText={setMonths} keyboardType="decimal-pad" />
        </Field>
      ) : null}
      {formula === 'fixed' ? (
        <Field label="Amount (₱)">
          <Input value={fixed} onChangeText={setFixed} keyboardType="decimal-pad" />
        </Field>
      ) : null}
      {formula === 'eligible_x_component_x_multiplier' ? (
        <>
          <Field label="Eligible earnings (₱)">
            <Input value={eligible} onChangeText={setEligible} keyboardType="decimal-pad" />
          </Field>
          <Field label="Your component (%)">
            <Input value={component} onChangeText={setComponent} keyboardType="decimal-pad" placeholder="13.81505" />
          </Field>
        </>
      ) : null}
      {kind === 'thirteenth' ? (
        <Note>Tax-free up to the ₱90,000 yearly cap. No de minimis.</Note>
      ) : (
        <>
          <Field label="Tax">
            <SlideSwitch label="Tax" value={taxable ? 'yes' : 'no'} onChange={(v) => setTaxable(v === 'yes')} options={[{ value: 'yes', label: 'Taxable' }, { value: 'no', label: 'Non-taxable' }]} />
          </Field>
          {taxable ? (
            <Field label="De minimis (₱, tax-free part)">
              <Input value={dm} onChangeText={setDm} keyboardType="decimal-pad" placeholder="0" />
            </Field>
          ) : <Note>Fully tax-free. It does not use the ₱90,000 yearly cap.</Note>}
        </>
      )}
      <SaveDeleteRow
        onSave={() => run(() => saveRule(supabase, payload()))}
        busy={busy}
        problem={problem}
        side={
          rule
            ? {
                label: 'Remove',
                danger: true,
                onPress: async () => {
                  if (await ask({ title: 'Remove this bonus?', goes: 'It leaves every future plan.', stays: 'Years already received keep their history.', confirmLabel: 'Remove', danger: true })) void run(() => archiveRule(supabase, rule.id));
                },
              }
            : undefined
        }
      />
    </Sheet>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  line: { gap: 6, marginBottom: 8 },
});
