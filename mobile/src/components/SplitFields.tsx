import { Text, View } from 'react-native';
import { pesoText } from '@/lib/lending/forms';
import { sharesOf, type SplitRow } from '@/lib/lending/split';
import { DateInput } from '~/components/DateInput';
import { Field, Input } from '~/components/Sheet';
import { Chip } from '~/components/ui';
import { fonts, useTheme } from '~/lib/theme';

/** Who you split a bill with, what each owes, and when you expect it. `total` is centavos, or null while the amount is not readable. */
export function SplitFields({ total, rows, onRows, dueOn, onDueOn, today }: { total: number | null; rows: SplitRow[]; onRows: (rows: SplitRow[]) => void; dueOn: string; onDueOn: (d: string) => void; today: string }) {
  const c = useTheme();
  const split = total !== null && total > 0 ? sharesOf(total, rows.map((r) => ({ ...r, name: r.name || 'them' }))) : null;
  const equal = total !== null && total > 0 ? pesoText(Math.floor(total / (rows.length + 1))) : 'equal share';
  const set = (i: number, change: Partial<SplitRow>) => onRows(rows.map((r, at) => (at === i ? { ...r, ...change } : r)));
  return (
    <View style={{ gap: 8 }}>
      {rows.map((r, i) => (
        <View key={i} style={{ gap: 6 }}>
          <Field label={`Person ${i + 1}`}>
            <Input value={r.name} onChangeText={(name) => set(i, { name })} maxLength={80} placeholder="Who owes you" />
          </Field>
          <Field label="Owes (₱)">
            <Input value={r.amount} onChangeText={(amount) => set(i, { amount })} keyboardType="decimal-pad" placeholder={equal} />
          </Field>
          {rows.length > 1 ? (
            <View style={{ flexDirection: 'row' }}>
              <Chip label="Remove" on={false} onPress={() => onRows(rows.filter((_, at) => at !== i))} />
            </View>
          ) : null}
        </View>
      ))}
      <View style={{ flexDirection: 'row' }}>
        <Chip label="Add person" on={false} onPress={() => onRows([...rows, { name: '', amount: '' }])} />
      </View>
      <Text accessibilityLiveRegion="polite" style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>
        {split === null ? 'Enter the whole bill above.' : 'error' in split ? split.error : `Your share: ${pesoText(split.mine)}. Only this counts as spending.`}
      </Text>
      <Field label="Expect it back by">
        <DateInput label="Expect it back by" value={dueOn} min={today} onChange={onDueOn} />
      </Field>
    </View>
  );
}
