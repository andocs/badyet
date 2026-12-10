import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, Text, View } from 'react-native';
import type { IsoDate, YearMonth } from '@/lib/domain/dates';
import { money } from '@/lib/domain/money';
import type { YearTax } from '@/lib/engine/projection';
import { isActual } from '@/lib/pay/status';
import { Amount, Card } from '~/components/ui';
import { fonts, useTheme } from '~/lib/theme';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The year's tax, as on the web: what comes back or is still to be taken, withheld against due, and the year's payslips. */
export function YearTaxCard({ tax, today, paydays, onMonth }: { tax: YearTax; today: IsoDate; paydays: { first: number; second: number }; onMonth: (month: YearMonth) => void }) {
  const c = useTheme();
  const back = tax.difference > 0;
  const short = tax.difference < 0;
  const top = Math.max(tax.withheld, tax.due, 1);
  const small = { color: c.muted, fontFamily: fonts.body, fontSize: 12 } as const;
  const bar = (label: string, value: number, color: string) => (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={small}>{label}</Text>
        <Amount value={money(value)} style={{ fontSize: 13 }} />
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: c.soft }}>
        <View style={{ height: 8, borderRadius: 4, width: `${(value / top) * 100}%`, backgroundColor: color }} />
      </View>
    </View>
  );
  const mark = (actual: boolean) => ({ height: 10, flex: 1, borderRadius: 5, ...(actual ? { backgroundColor: c.accent } : { borderWidth: 1.5, borderStyle: 'dashed' as const, borderColor: c.muted }) });
  return (
    <Card>
      <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 14, padding: 16, gap: 2 }}>
        <Text style={{ color: '#bfe9dc', fontFamily: fonts.bodyBold, fontSize: 12 }}>
          Your {tax.year} tax · {back ? 'Refund' : short ? 'Short' : 'On track'}
        </Text>
        <Amount value={money(Math.abs(tax.difference))} style={{ color: '#fff', fontFamily: fonts.display, fontSize: 32, lineHeight: 38 }} fit />
        <Text style={{ color: '#fff', fontFamily: fonts.body, fontSize: 13 }}>{back ? 'comes back with your 2nd December pay' : short ? 'comes off your 2nd December pay' : 'nothing to adjust in December'}</Text>
      </LinearGradient>
      {bar('Withheld', tax.withheld, short ? c.gold : c.accent)}
      {bar('Due for the year', tax.due, c.muted)}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={small}>Taxable pay</Text>
        <Amount value={tax.taxable} style={{ fontSize: 13 }} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
        {MON.map((name, i) => {
          const month = `${tax.year}-${String(i + 1).padStart(2, '0')}` as YearMonth;
          const first = isActual(month, 'first', today, paydays);
          const second = isActual(month, 'second', today, paydays);
          return (
            <Pressable key={name} onPress={() => onMonth(month)} accessibilityRole="button" accessibilityLabel={`${name} payslips: 1st ${first ? 'actual' : 'planned'}, 2nd ${second ? 'actual' : 'planned'}`} style={{ width: '16.66%', minHeight: 44, paddingHorizontal: 3, gap: 4, justifyContent: 'center' }}>
              <Text style={[small, { textAlign: 'center' }]}>{name}</Text>
              <View style={{ flexDirection: 'row', gap: 3 }}>
                <View style={mark(first)} />
                <View style={mark(second)} />
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 14 }}>
        {([['Actual', true], ['Planned', false]] as const).map(([label, actual]) => (
          <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 14, flexDirection: 'row' }}>
              <View style={mark(actual)} />
            </View>
            <Text style={small}>{label}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}
