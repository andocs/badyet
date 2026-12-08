import { useState } from 'react';
import { Text, View } from 'react-native';
import type { Card } from '@/lib/cards/load';
import { parseCardSettings, saveCardSettings } from '@/lib/cards/save';
import { money } from '@/lib/domain/money';
import { shortDate } from '@/lib/now/format';
import { DateInput } from '~/components/DateInput';
import { Field, Input, Sheet, SheetActions } from '~/components/Sheet';
import { Amount, Chip } from '~/components/ui';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

/** A card's billing periods (charged, paid, still to pay) and the button for its settings. */
export function CardBilling({ card, onEdit }: { card: Card; onEdit: () => void }) {
  const c = useTheme();
  const text = { color: c.muted, fontFamily: fonts.body, fontSize: 13 } as const;
  const line = (label: string, value: number, bold?: boolean) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={[text, bold ? { color: c.ink, fontFamily: fonts.bodyBold } : null]}>{label}</Text>
      <Amount value={money(value)} style={{ fontSize: 14 }} />
    </View>
  );
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>Billing periods</Text>
      {card.periods.length === 0 ? <Text style={text}>Add the statement day and due day in Card settings to see billing periods and reminders.</Text> : null}
      {card.periods.map((p) => (
        <View key={p.end} style={{ backgroundColor: c.soft, borderRadius: 8, padding: 12, gap: 4 }}>
          <Text style={[text, { color: c.ink }]}>
            {shortDate(p.start)} to {shortDate(p.end)} · {p.open ? 'running' : p.remaining === 0 ? 'paid' : p.dueOn ? `due ${shortDate(p.dueOn)}` : 'to pay'}
          </Text>
          {line('Spent', p.spent)}
          {p.open ? null : line('Statement total', p.statement)}
          {line('Paid', p.paid)}
          {line(p.open ? 'Owed now' : 'Still to pay', p.remaining, true)}
        </View>
      ))}
      <View style={{ flexDirection: 'row' }}>
        <Chip label="Card settings" on={false} onPress={onEdit} />
      </View>
    </View>
  );
}

const pesos = (n: number | null) => (n === null ? '' : (n / 100).toFixed(2));

export function CardSettingsSheet({ card, onClose, onSaved }: { card: Card; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    creditLimit: pesos(card.limit),
    statementDay: card.statementDay?.toString() ?? '',
    dueDay: card.dueDay?.toString() ?? '',
    warnPct: card.warnPct?.toString() ?? '',
    spendTarget: pesos(card.target),
    targetSince: card.targetSince ?? '',
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = (key: keyof typeof f, label: string, keyboard: 'decimal-pad' | 'number-pad') => (
    <Field label={label}>
      <Input value={f[key]} onChangeText={(v) => setF({ ...f, [key]: v })} keyboardType={keyboard} />
    </Field>
  );
  const save = async () => {
    const parsed = parseCardSettings(f);
    if (!parsed.ok) return setProblem(parsed.error);
    setBusy(true);
    setProblem(null);
    const r = await saveCardSettings(supabase, card.id, parsed.value);
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved();
  };
  return (
    <Sheet title={`${card.name} settings`} onClose={onClose}>
      {field('creditLimit', 'Credit limit (₱)', 'decimal-pad')}
      {field('statementDay', 'Statement day (1 to 31)', 'number-pad')}
      {field('dueDay', 'Due day (1 to 31)', 'number-pad')}
      {field('warnPct', 'Warn me at this % of the limit (80 if empty)', 'number-pad')}
      {field('spendTarget', 'Spend target (₱, optional)', 'decimal-pad')}
      <Field label="Count the target from (not picked = each billing period)">
        <DateInput label="Count the target from" value={f.targetSince} onChange={(targetSince) => setF({ ...f, targetSince })} />
      </Field>
      {f.targetSince ? (
        <View style={{ flexDirection: 'row' }}>
          <Chip label="Use each billing period" on={false} onPress={() => setF({ ...f, targetSince: '' })} />
        </View>
      ) : null}
      <SheetActions onClose={onClose} onSave={() => void save()} busy={busy} problem={problem} />
    </Sheet>
  );
}
