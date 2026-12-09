import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatPesos, money, parsePesos } from '@/lib/domain/money';
import type { ForecastRow } from '@/lib/funds/forecast';
import { AppSwitch } from '~/components/AppSwitch';
import { Dropdown } from '~/components/Dropdown';
import { SaveDeleteRow } from '~/components/SaveDeleteRow';
import { Field, Input, Sheet } from '~/components/Sheet';
import { bulkOverride, resetMonths, saveOverride } from '~/lib/fundsWrite';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useSheetRun } from '~/lib/useSheetRun';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WHY = (r: string) =>
  r.startsWith('priority') ? `Priority ${r.slice(9)}` : r === 'cap hit' ? 'Cap reached' : r === 'pool ran out' ? 'Pool ran out' : r === 'takes the rest' ? 'Takes the rest' : r === 'pinned' ? 'Pinned' : r === 'skipped' ? 'Skipped' : r === 'bonus savings' ? 'Bonus savings' : r === 'budget line' ? 'From its budget line' : r === 'budget line, rest to shared savings' ? 'From its budget line; the rest went to shared savings' : r === 'next step' ? 'Next step' : r === 'waits for other funds' ? 'Next step waits for other funds' : r;

type Fund = { id: string; name: string; color: string };

function SmallBtn({ label, on, onPress, icon }: { label?: string; on?: boolean; onPress: () => void; icon?: 'arrow-up' | 'arrow-down' }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label ?? (icon === 'arrow-up' ? 'Move up' : 'Move down')} accessibilityState={{ selected: !!on }} style={[s.small, { backgroundColor: on ? c.tint : c.soft }, icon ? { paddingHorizontal: 0, width: 36 } : null]}>
      {icon ? <Ionicons name={icon} size={16} color={c.ink} /> : <Text style={{ color: on ? c.accentText : c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>{label}</Text>}
    </Pressable>
  );
}

/** Change a month: the priority of each fund (pin an amount, skip, or move it), where bonus savings go, and a note. Or put the month back to the default. */
export function MonthChangeSheet({
  row, funds, order: orderIn, pins: pinsIn, skips: skipsIn, note: noteIn, overflow: overflowIn, onClose, onSaved,
}: {
  row: ForecastRow;
  funds: Fund[];
  order: string[] | null;
  pins: Record<string, number>;
  skips: string[];
  note: string;
  /** Where bonus money a full fund cannot take goes: null = next in priority, 'none' = nowhere, or a fund id. */
  overflow: string | null;
  onClose: () => void;
  onSaved: (message?: string) => void;
}) {
  const c = useTheme();
  const { hide } = useHide();
  const [order, setOrder] = useState<string[]>(orderIn ?? funds.map((f) => f.id));
  const [custom, setCustom] = useState(orderIn !== null);
  const [pins, setPins] = useState<Record<string, string>>(Object.fromEntries(Object.entries(pinsIn).map(([k, v]) => [k, formatPesos(money(v), { symbol: false })])));
  const [skips, setSkips] = useState<string[]>(skipsIn);
  const [overflow, setOverflow] = useState<string | null>(overflowIn);
  const [note, setNote] = useState(noteIn);
  const { problem, busy, run } = useSheetRun(onSaved);
  const byId = new Map(funds.map((f) => [f.id, f]));
  const ordered = order.map((id) => byId.get(id)).filter((f): f is Fund => !!f);

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const n = [...order];
    [n[i], n[j]] = [n[j]!, n[i]!];
    setOrder(n);
    setCustom(true);
  };
  const togglePin = (id: string) => {
    if (id in pins) {
      setPins(({ [id]: _drop, ...rest }) => rest);
    } else {
      setPins((p) => ({ ...p, [id]: '' }));
      setSkips((x) => x.filter((y) => y !== id));
    }
  };
  const toggleSkip = (id: string) => {
    if (skips.includes(id)) setSkips((x) => x.filter((y) => y !== id));
    else {
      setSkips((x) => [...x, id]);
      setPins(({ [id]: _drop, ...rest }) => rest);
    }
  };

  const save = () => {
    const pinMap: Record<string, number> = {};
    for (const [id, t] of Object.entries(pins)) {
      const v = t.trim() === '' ? undefined : parsePesos(t.trim());
      if (v !== undefined && !skips.includes(id)) pinMap[id] = v;
    }
    return run(() => saveOverride(supabase, { months: [row.month], order: custom ? order : null, pins: pinMap, skips, note, overflow }), 'Month saved.');
  };

  return (
    <Sheet title="Change a month" subtitle={`${MON[Number(row.month.slice(5)) - 1]} ${row.month.slice(0, 4)}`} icon="calendar-outline" onClose={onClose}>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>
        Pool {peso(row.pool, hide)}
        {row.bonuses.map((b) => ` · ${b.name} ${peso(b.net, hide)}`).join('')}
      </Text>
      <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 16 }}>Priority this month</Text>
      {ordered.map((f, i) => {
        const cell = row.funds[f.id];
        return (
          <View key={f.id} style={[s.card, { backgroundColor: c.surface, borderColor: c.line }]}>
            <View style={s.between}>
              <View style={[s.row, { flex: 1 }]}>
                <View style={[s.dot, { backgroundColor: f.color }]} />
                <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15, flexShrink: 1 }}>{f.name}</Text>
              </View>
              {cell ? <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>{peso(money(cell.amount + cell.bonus), hide)}</Text> : null}
            </View>
            {cell ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{cell.reasons.map(WHY).join(' · ') || 'Nothing this month'}</Text> : null}
            <View style={s.row}>
              <SmallBtn label="Pin amount" on={f.id in pins} onPress={() => togglePin(f.id)} />
              <SmallBtn label="Skip" on={skips.includes(f.id)} onPress={() => toggleSkip(f.id)} />
              <View style={{ flex: 1 }} />
              <SmallBtn icon="arrow-up" onPress={() => move(i, -1)} />
              <SmallBtn icon="arrow-down" onPress={() => move(i, 1)} />
            </View>
          </View>
        );
      })}
      {ordered
        .filter((f) => f.id in pins)
        .map((f) => (
          <Field key={f.id} label={`Pin ${f.name} at (₱)`}>
            <Input value={pins[f.id] ?? ''} onChangeText={(t) => setPins((p) => ({ ...p, [f.id]: t }))} keyboardType="decimal-pad" placeholder="Empty = by the rule" />
          </Field>
        ))}
      <Field label="This month's bonus savings go">
        <Dropdown
          showLabel={false}
          label="Bonus savings go"
          value={overflow ?? ''}
          options={[{ value: '', label: "Down this month's priority order (default)" }, ...funds.map((f) => ({ value: f.id, label: `${f.name} first` })), { value: 'none', label: 'Nowhere (leave it unplaced)' }]}
          onChange={(v) => setOverflow(v || null)}
        />
      </Field>
      <Field label="Note (optional)">
        <Input value={note} onChangeText={setNote} maxLength={200} />
      </Field>
      <SaveDeleteRow onSave={save} busy={busy} problem={problem} saveLabel="Save this month" side={{ label: 'Reset', onPress: () => void run(() => resetMonths(supabase, [row.month]), 'Month reset.') }} />
    </Sheet>
  );
}

/** One change across the ticked months: put a fund first, pin an amount for one, or skip it. */
export function BulkMonthsSheet({ months, funds, marks, onClose, onSaved }: { months: string[]; funds: Fund[]; /** Months that already have a pin or a skip. */ marks: Record<string, 'pinned' | 'skipped'>; onClose: () => void; onSaved: (message?: string) => void }) {
  const c = useTheme();
  const [picked, setPicked] = useState<string[]>([]);
  const [first, setFirst] = useState('');
  const [pinFund, setPinFund] = useState('');
  const [amount, setAmount] = useState('');
  const [skip, setSkip] = useState(false);
  const { problem, setProblem, busy, run } = useSheetRun(onSaved);
  const toggle = (m: string) => setPicked((p) => (p.includes(m) ? p.filter((x) => x !== m) : [...p, m]));
  const options = [{ value: '', label: 'None' }, ...funds.map((f) => ({ value: f.id, label: f.name }))];
  const pinName = funds.find((f) => f.id === pinFund)?.name;

  const apply = () => {
    if (picked.length === 0) return setProblem('Tick the months.');
    if (first === '' && pinFund === '') return setProblem('Choose a fund to put first, or one to pin or skip.');
    const months2 = [...picked].sort();
    void run(async () => {
      if (first !== '') {
        const r = await bulkOverride(supabase, { months: months2, op: 'first', fundId: first });
        if ('error' in r) return r;
      }
      if (pinFund !== '') {
        if (skip) return bulkOverride(supabase, { months: months2, op: 'skip', fundId: pinFund });
        const v = amount.trim() === '' ? undefined : parsePesos(amount.trim());
        if (v === undefined) return { error: 'Enter the amount to pin.' };
        return bulkOverride(supabase, { months: months2, op: 'pin', fundId: pinFund, amount: v });
      }
      return { ok: true as const };
    }, 'Months saved.');
  };

  return (
    <Sheet title="Edit months in bulk" icon="calendar-outline" onClose={onClose}>
      <View style={[s.row, { gap: 14 }]}>
        <View style={s.row}>
          <View style={[s.key, { borderColor: c.gold }]} />
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>pinned</Text>
        </View>
        <View style={s.row}>
          <View style={[s.key, { borderColor: c.muted, borderStyle: 'dashed' }]} />
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>skipped</Text>
        </View>
      </View>
      <View style={s.grid}>
        {months.map((m) => {
          const on = picked.includes(m);
          const mark = marks[m];
          return (
            <Pressable
              key={m}
              onPress={() => toggle(m)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${MON[Number(m.slice(5)) - 1]}${mark ? `, ${mark}` : ''}`}
              style={[s.month, { backgroundColor: on ? c.tint : c.soft, borderColor: on ? c.accent : mark === 'pinned' ? c.gold : mark === 'skipped' ? c.muted : 'transparent', borderStyle: !on && mark === 'skipped' ? 'dashed' : 'solid' }]}
            >
              <Text style={{ color: on ? c.accentText : c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{MON[Number(m.slice(5)) - 1]}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 13 }}>
        {picked.length} {picked.length === 1 ? 'month' : 'months'} ticked
      </Text>
      <Field label="Put first">
        <Dropdown showLabel={false} label="Put first" value={first} options={options} onChange={setFirst} />
      </Field>
      <Field label="Pin">
        <Dropdown showLabel={false} label="Pin" value={pinFund} options={options} onChange={(v) => { setPinFund(v); if (v === '') setSkip(false); }} />
      </Field>
      {pinFund !== '' && !skip ? (
        <Field label={`Pin ${pinName ?? ''} at (₱)`}>
          <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        </Field>
      ) : null}
      <View style={s.between}>
        <Text style={{ color: c.ink, fontFamily: fonts.body, fontSize: 14, flex: 1 }}>Skip {pinName ?? 'the pinned fund'}</Text>
        <AppSwitch value={skip} onValueChange={setSkip} disabled={pinFund === ''} label={`Skip ${pinName ?? 'the pinned fund'}`} />
      </View>
      <SaveDeleteRow
        onSave={apply}
        busy={busy}
        problem={problem}
        saveLabel="Apply"
        side={{ label: 'Reset', onPress: () => (picked.length === 0 ? setProblem('Tick the months.') : void run(() => resetMonths(supabase, picked), 'Months reset.')) }}
      />
    </Sheet>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  small: { minHeight: 36, borderRadius: 999, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  month: { flexBasis: '22%', flexGrow: 1, minHeight: 46, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  key: { width: 12, height: 12, borderRadius: 3, borderWidth: 2 },
});
