import { useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { isoDate, type IsoDate } from '@/lib/domain/dates';
import { money, parsePesos } from '@/lib/domain/money';
import { loadLendingContext } from '@/lib/lending/context';
import { splitDue } from '@/lib/lending/split';
import { addPerson, MAX_OTHERS, newItem, preview, removePerson, summaryText, type BillDraft, type DraftDiscount, type DraftItem, type DraftPerson } from '@/lib/split/draft';
import { DateInput } from '~/components/DateInput';
import { SwitchRow } from '~/components/Entry';
import { DateField } from '~/components/Lending';
import { Field, Input } from '~/components/Sheet';
import { SlideSwitch } from '~/components/SlideSwitch';
import { Stepper } from '~/components/Stepper';
import { Chip } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

const COLORS = ['#087A5A', '#2F5BD7', '#7A3FB8', '#B83A86', '#C2490A', '#0F7A95', '#8A6100', '#B03030'];
const MODES = [
  { value: 'equal', label: 'Split equally' },
  { value: 'items', label: 'By item' },
  { value: 'shares', label: 'By shares' },
  { value: 'percent', label: 'By %' },
  { value: 'amount', label: 'By amount' },
] as const;
const HOW = [
  { value: 'equal', label: 'Split equally' },
  { value: 'proportional', label: 'By what each ordered' },
];

/** The line under a split form: what saving records. `total` is centavos, or null while the amount is not readable. */
export function splitLine(draft: BillDraft, total: number | null, hide: boolean): string {
  if (!total || total <= 0) return 'Enter the whole bill above.';
  const { spending, owed } = preview(draft, total);
  return `${peso(money(spending), hide)} to your spending${owed ? ` · ${peso(money(owed), hide)} owed to you` : ''}`;
}

/**
 * The bill splitter, living inside a form: people, then items and charges when splitting by item, then the summary.
 * The amount above the splitter is the whole bill; the first person is you.
 */
export function Splitter({ draft, onChange, total, today, onUseTotal }: { draft: BillDraft; onChange: (draft: BillDraft) => void; total: number | null; today: IsoDate; onUseTotal: (centavos: number) => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const [step, setStep] = useState(0);
  const [view, setView] = useState<'item' | 'person'>('item');
  const [focus, setFocus] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(draft.people[0]!.id);
  // Who you have split or lent to before, and your paydays. The splitter works without them.
  const { data: lending } = useLoad(() => loadLendingContext(supabase));

  const items = draft.mode === 'items';
  const steps = items ? ['People', 'Items', 'Charges', 'Summary'] : ['People', 'Summary'];
  const at = Math.min(step, steps.length - 1);
  const name = steps[at];
  const { result } = preview(draft, total ?? 0);
  const p$ = (n: number) => peso(money(n), hide);

  const set = (change: Partial<BillDraft>) => onChange({ ...draft, ...change });
  const setPerson = (id: string, change: Partial<DraftPerson>) => set({ people: draft.people.map((p) => (p.id === id ? { ...p, ...change } : p)) });
  const setItem = (n: number, change: Partial<DraftItem>) => set({ items: draft.items.map((it, i) => (i === n ? { ...it, ...change } : it)) });
  const setDiscount = (n: number, change: Partial<DraftDiscount>) => set({ discounts: draft.discounts.map((d, i) => (i === n ? { ...d, ...change } : d)) });
  const toggleWho = (n: number, id: string) => {
    const who = { ...draft.items[n]!.who };
    if (who[id]) delete who[id];
    else who[id] = 1;
    setItem(n, { who });
  };
  const morePortion = (n: number) => {
    const who = { ...draft.items[n]!.who };
    const fewest = Object.keys(who).sort((a, b) => who[a]! - who[b]!)[0]!;
    who[fewest] = who[fewest]! + 1;
    setItem(n, { who });
  };
  const nameOf = (id: string) => draft.people.find((p) => p.id === id)?.name.trim() || 'Someone';

  const muted = { color: c.muted, fontFamily: fonts.body, fontSize: 12 } as const;
  const strong = { color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 } as const;
  const heading = { color: c.ink, fontFamily: fonts.display, fontSize: 15 } as const;
  const avatar = (id: string) => {
    const i = Math.max(0, draft.people.findIndex((p) => p.id === id));
    return (
      <View style={[s.avatar, { backgroundColor: COLORS[i % COLORS.length] }]}>
        <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: 12 }}>{nameOf(id)[0]!.toUpperCase()}</Text>
      </View>
    );
  };
  const face = (id: string, on: boolean, onPress: () => void, extra = '') => (
    <Pressable key={id} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[s.face, { borderColor: on ? c.accent : c.line, backgroundColor: on ? c.soft : 'transparent' }]}>
      {avatar(id)}
      <Text style={[strong, { color: on ? c.ink : c.muted }]}>{nameOf(id)}{extra}</Text>
    </Pressable>
  );
  const cross = (label: string, onPress: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[s.cross, { backgroundColor: c.soft }]}>
      <Text style={{ color: c.muted, fontSize: 14 }}>✕</Text>
    </Pressable>
  );
  const amountInput = (label: string, value: string, onText: (v: string) => void, spoken = label) => (
    <Field label={label}>
      <Input value={value} onChangeText={onText} keyboardType="decimal-pad" accessibilityLabel={spoken} />
    </Field>
  );

  const people = () => {
    const known = (lending?.lend.people ?? []).filter((n) => !draft.people.some((p) => p.name.trim().toLowerCase() === n.toLowerCase())).slice(0, 5);
    const full = draft.people.length > MAX_OTHERS;
    // A recent name fills a guest who has not been named yet, before adding another.
    const addNamed = (n: string) => {
      const guest = draft.people.slice(1).find((p) => /^Guest \d+$/.test(p.name) || !p.name.trim());
      if (guest) setPerson(guest.id, { name: n });
      else onChange(addPerson(draft, n));
    };
    return (
      <>
        <View style={s.chips}>
          {MODES.map((m) => (
            <Chip key={m.value} label={m.label} on={draft.mode === m.value} onPress={() => set({ mode: m.value })} />
          ))}
        </View>
        {draft.people.map((p, i) => (
          <View key={p.id} style={{ gap: 6 }}>
            <View style={s.row}>
              {avatar(p.id)}
              <View style={{ flex: 1 }}>
                <Field label={i === 0 ? 'This is you' : 'Name'}>
                  <Input value={p.name} onChangeText={(v) => setPerson(p.id, { name: v })} maxLength={80} selectTextOnFocus accessibilityLabel={i === 0 ? 'Your name' : `Name of person ${i + 1}`} />
                </Field>
              </View>
              {draft.mode === 'percent' ? <View style={s.narrow}>{amountInput('%', p.percent, (v) => setPerson(p.id, { percent: v }), `Percent for ${nameOf(p.id)}`)}</View> : null}
              {draft.mode === 'amount' ? <View style={s.medium}>{amountInput('Owes (₱)', p.amount, (v) => setPerson(p.id, { amount: v }), `${nameOf(p.id)} owes`)}</View> : null}
              {i > 0 ? cross(`Remove ${nameOf(p.id)}`, () => onChange(removePerson(draft, p.id))) : null}
            </View>
            {draft.mode === 'shares' ? <Stepper label={`${nameOf(p.id)}’s shares`} value={p.shares} onChange={(v) => setPerson(p.id, { shares: v })} /> : null}
          </View>
        ))}
        <View style={s.chips}>
          {full ? null : <Chip label="+ Add person" on={false} onPress={() => onChange(addPerson(draft))} />}
          {full ? null : known.map((n) => <Chip key={n} label={`+ ${n}`} on={false} onPress={() => addNamed(n)} />)}
        </View>
        <View style={[s.section, { borderTopColor: c.line }]}>
          <Text style={muted}>Senior or PWD discount for</Text>
          <View style={s.chips}>{draft.people.map((p) => face(p.id, p.senior, () => setPerson(p.id, { senior: !p.senior })))}</View>
        </View>
      </>
    );
  };

  const itemCard = (it: DraftItem, n: number) => {
    const takers = draft.people.filter((p) => it.who[p.id]);
    const portions = takers.reduce((a, p) => a + it.who[p.id]!, 0);
    const cost = Math.max(0, parsePesos(it.price.trim()) ?? 0) * it.qty;
    return (
      <View key={n} style={[s.item, { borderColor: c.line }]}>
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Field label="Item">
              <Input value={it.name} onChangeText={(v) => setItem(n, { name: v })} maxLength={60} accessibilityLabel={`Item ${n + 1} name`} />
            </Field>
          </View>
          <View style={s.medium}>{amountInput('Each (₱)', it.price, (v) => setItem(n, { price: v }), `Price of item ${n + 1}`)}</View>
          {cross(`Remove item ${n + 1}`, () => set({ items: draft.items.filter((_, i) => i !== n) }))}
        </View>
        <Stepper label="Quantity" value={it.qty} min={1} max={99} onChange={(v) => setItem(n, { qty: v })} />
        <View style={s.chips}>{draft.people.map((p) => face(p.id, !!it.who[p.id], () => toggleWho(n, p.id), (it.who[p.id] ?? 0) > 1 ? ` ${it.who[p.id]}×` : ''))}</View>
        <Text style={muted}>
          {takers.length === 0 ? 'Nobody yet: tap who had it' : takers.length === 1 ? `All ${nameOf(takers[0]!.id)}: ${p$(cost)}` : `${takers.length} people · about ${p$(Math.round(cost / portions))} a portion`}
        </Text>
        <View style={s.chips}>
          <Chip label="Everyone" on={false} onPress={() => setItem(n, { who: Object.fromEntries(draft.people.map((p) => [p.id, it.who[p.id] ?? 1])) })} />
          {takers.length > 0 ? <Chip label="+ portion" on={false} onPress={() => morePortion(n)} /> : null}
        </View>
      </View>
    );
  };

  const itemStep = () => {
    const who = draft.people.find((p) => p.id === focus) ?? draft.people[0]!;
    return (
      <>
        <SlideSwitch label="How to enter items" value={view} onChange={(v) => setView(v as 'item' | 'person')} options={[{ value: 'item', label: 'Item by item' }, { value: 'person', label: 'Person by person' }]} />
        {view === 'item' ? (
          <>
            {draft.items.map(itemCard)}
            <View style={s.chips}>
              <Chip label="+ Add item" on={false} onPress={() => set({ items: [...draft.items, newItem()] })} />
            </View>
          </>
        ) : (
          <>
            <View style={s.chips}>{result.people.map((p) => face(p.id, p.id === who.id, () => setFocus(p.id), ` · ${p$(p.base)}`))}</View>
            <Text style={muted}>Tap what {who.id === draft.people[0]!.id ? 'you' : nameOf(who.id)} had</Text>
            {draft.items.map((it, n) => {
              const on = !!it.who[who.id];
              const sharing = Object.keys(it.who).length;
              return (
                <Pressable key={n} onPress={() => toggleWho(n, who.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={[s.item, { borderColor: on ? c.accent : c.line }]}>
                  <Text style={strong}>{it.name || `Item ${n + 1}`}{it.qty > 1 ? ` ×${it.qty}` : ''}</Text>
                  <Text style={muted}>{on ? '✓ Included' : 'Not included'} · {sharing} sharing</Text>
                </Pressable>
              );
            })}
          </>
        )}
      </>
    );
  };

  const charges = () => (
    <>
      <Text style={heading}>Service charge</Text>
      <SlideSwitch label="Service charge" value={draft.serviceType} onChange={(v) => set({ serviceType: v as 'pct' | 'amt' })} options={[{ value: 'pct', label: 'Percent' }, { value: 'amt', label: 'Flat amount' }]} />
      {draft.serviceType === 'pct' ? (
        <>
          <Stepper label="Percent of the food" suffix="%" value={draft.servicePercent} max={100} onChange={(v) => set({ servicePercent: v })} />
          <SlideSwitch label="Worked on the price" value={draft.serviceOn} onChange={(v) => set({ serviceOn: v as 'before' | 'after' })} options={[{ value: 'after', label: 'After discounts' }, { value: 'before', label: 'Before discounts' }]} />
        </>
      ) : (
        <>
          {amountInput('Service charge as printed (₱)', draft.serviceAmount, (v) => set({ serviceAmount: v }))}
          <Text style={muted}>Shared by what each person ordered.</Text>
        </>
      )}
      <View style={[s.section, { borderTopColor: c.line }]}>
        {amountInput('Delivery or other fee (₱)', draft.delivery, (v) => set({ delivery: v }))}
        <SlideSwitch label="How the fee is split" value={draft.deliveryHow} onChange={(v) => set({ deliveryHow: v as BillDraft['deliveryHow'] })} options={HOW} />
        {amountInput('Tip (₱)', draft.tip, (v) => set({ tip: v }))}
        <SlideSwitch label="How the tip is split" value={draft.tipHow} onChange={(v) => set({ tipHow: v as BillDraft['tipHow'] })} options={HOW} />
      </View>
      <View style={[s.section, { borderTopColor: c.line }]}>
        <Text style={heading}>Discounts and vouchers</Text>
        {draft.discounts.map((d, i) => (
          <View key={i} style={[s.item, { borderColor: c.line }]}>
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Field label="Name">
                  <Input value={d.label} onChangeText={(v) => setDiscount(i, { label: v })} maxLength={40} accessibilityLabel={`Discount ${i + 1} name`} />
                </Field>
              </View>
              <View style={s.medium}>{amountInput(d.type === 'pct' ? 'Percent' : 'Amount (₱)', d.value, (v) => setDiscount(i, { value: v }), `Discount ${i + 1} value`)}</View>
              {cross(`Remove discount ${i + 1}`, () => set({ discounts: draft.discounts.filter((_, at2) => at2 !== i) }))}
            </View>
            <View style={s.chips}>
              <Chip label={d.type === 'pct' ? '% off ⇄' : '₱ off ⇄'} on={false} onPress={() => setDiscount(i, { type: d.type === 'pct' ? 'amt' : 'pct' })} />
              <Chip label="Whole bill" on={d.scope === 'all'} onPress={() => setDiscount(i, { scope: 'all' })} />
              {draft.people.map((p) => (
                <Chip key={p.id} label={nameOf(p.id)} on={d.scope === p.id} onPress={() => setDiscount(i, { scope: p.id })} />
              ))}
            </View>
          </View>
        ))}
        <View style={s.chips}>
          <Chip label="+ Discount or voucher" on={false} onPress={() => set({ discounts: [...draft.discounts, { label: 'Voucher', type: 'amt', value: '', scope: 'all' }] })} />
        </View>
      </View>
      <View style={[s.section, { borderTopColor: c.line }]}>
        <SwitchRow label="Round others to whole pesos" note="You take the odd centavos" value={draft.round} onChange={(round) => set({ round })} />
      </View>
    </>
  );

  const summary = () => {
    const me = draft.people[0]!.id;
    const kv = (label: string, value: number, key: string = label) =>
      value ? (
        <View key={key} style={s.between}>
          <Text style={muted}>{label}</Text>
          <Text style={muted}>{p$(value)}</Text>
        </View>
      ) : null;
    const box = (text: string, ok: boolean) => (
      <View style={[s.note, { backgroundColor: ok ? c.soft : c.errTint }]}>
        <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>{text}</Text>
      </View>
    );
    const ready = total !== null && total > 0;
    return (
      <>
        {!ready ? box('Enter the whole bill above.', false) : null}
        {ready && result.unassigned !== 0 ? box(`${p$(Math.abs(result.unassigned))} ${result.unassigned > 0 ? 'is not assigned to anyone' : 'too much is assigned'}.`, false) : null}
        {items && ready ? (result.total === total ? box('✓ The items and charges match the amount above.', true) : box(`Items and charges come to ${p$(result.total)}; the amount above is ${p$(total!)}.`, false)) : null}
        {items && result.total > 0 && result.total !== total ? (
          <View style={s.chips}>
            <Chip label={`Use ${p$(result.total)}`} on={false} onPress={() => onUseTotal(result.total)} />
          </View>
        ) : null}
        {result.people.map((p) => (
          <View key={p.id} style={[s.item, { borderColor: c.line }]}>
            <Pressable onPress={() => setOpen(open === p.id ? null : p.id)} accessibilityRole="button" accessibilityState={{ expanded: open === p.id }} style={[s.row, { minHeight: 44 }]}>
              {avatar(p.id)}
              <Text style={[strong, { flex: 1 }]}>{nameOf(p.id)}</Text>
              <Text style={strong}>{p$(p.owes)}</Text>
              <Text style={muted}>{open === p.id ? '▴' : '▾'}</Text>
            </Pressable>
            {open === p.id ? (
              <View style={{ gap: 4 }}>
                {p.lines.length > 0 ? p.lines.map((l, i) => kv(l.name, l.amount, `line-${i}`)) : kv('Share of the bill', p.base)}
                {kv('VAT exemption', -p.vatExempt)}
                {kv('Senior or PWD 20%', -p.senior)}
                {kv('Discounts', -p.discount)}
                {kv('Service charge', p.service)}
                {kv('Delivery or fee', p.delivery)}
                {kv('Tip', p.tip)}
              </View>
            ) : null}
          </View>
        ))}
        <View style={[s.section, { borderTopColor: c.line }]}>
          <Text style={heading}>Who paid</Text>
          <Text style={muted}>You paid what is left. Add what others put in.</Text>
          <View style={s.between}>
            <Text style={strong}>{nameOf(me)}</Text>
            <Text style={strong}>{p$(result.people[0]!.paid)}</Text>
          </View>
          {draft.people.slice(1).map((p) => (
            <View key={p.id}>{amountInput(`${nameOf(p.id)} paid (₱)`, p.paid, (v) => setPerson(p.id, { paid: v }))}</View>
          ))}
        </View>
        <View style={[s.section, { borderTopColor: c.line }]}>
          <Text style={heading}>Settle up</Text>
          {result.settle.length === 0 ? <Text style={muted}>Everyone is square.</Text> : null}
          {result.settle.map((t) => (
            <View key={`${t.from}-${t.to}`}>
              {t.to === me ? box(`${nameOf(t.from)} owes you ${p$(t.amount)} · goes to Lending`, true) : <Text style={muted}>{t.from === me ? 'You owe' : `${nameOf(t.from)} owes`} {nameOf(t.to)} {p$(t.amount)} · shown only, not tracked</Text>}
            </View>
          ))}
          {lending ? (
            <DateField label="Expect it back by" value={draft.dueOn} onChange={(dueOn) => set({ dueOn })} ctx={lending.lend} />
          ) : (
            <Field label="Expect it back by">
              <DateInput label="Expect it back by" value={draft.dueOn} min={today} onChange={(dueOn) => set({ dueOn })} />
              <View style={s.chips}>
                <Chip label="In 1 week" on={draft.dueOn === splitDue(isoDate(today))} onPress={() => set({ dueOn: splitDue(isoDate(today)) })} />
              </View>
            </Field>
          )}
          {ready ? (
            <View style={s.chips}>
              <Chip label="Share summary" on={false} onPress={() => void Share.share({ message: summaryText(draft, total!) })} />
            </View>
          ) : null}
        </View>
      </>
    );
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={s.progress}>
        {steps.map((label, i) => (
          <Pressable key={label} onPress={() => setStep(i)} accessibilityRole="tab" accessibilityState={{ selected: i === at }} style={s.progressStep}>
            <View style={[s.bar, { backgroundColor: i <= at ? c.accent : c.line }]} />
            <Text style={{ color: i === at ? c.ink : c.muted, fontFamily: fonts.bodyBold, fontSize: 12 }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {name === 'People' ? people() : name === 'Items' ? itemStep() : name === 'Charges' ? charges() : summary()}
      <View style={s.between}>
        {at > 0 ? <Chip label="Back" on={false} onPress={() => setStep(at - 1)} /> : <View />}
        {at < steps.length - 1 ? <Chip label={`Next: ${steps[at + 1]}`} on={false} onPress={() => setStep(at + 1)} /> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  narrow: { width: 76 },
  medium: { width: 104 },
  avatar: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  face: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, borderWidth: 1.5, borderRadius: 999, paddingLeft: 6, paddingRight: 12 },
  cross: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  item: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 8 },
  section: { borderTopWidth: 1, paddingTop: 12, gap: 10 },
  note: { borderRadius: 10, padding: 12 },
  progress: { flexDirection: 'row', gap: 6 },
  progressStep: { flex: 1, gap: 4, minHeight: 36 },
  bar: { height: 4, borderRadius: 2 },
});
