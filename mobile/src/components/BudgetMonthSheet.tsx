import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MonthStepper } from '~/components/MonthStepper';
import { PressScale } from '~/components/PressScale';
import { Sheet } from '~/components/Sheet';
import { fonts, useTheme } from '~/lib/theme';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Month and year grid: year arrows on top, twelve months below. `value` and the result are YYYY-MM. */
export function BudgetMonthSheet({ value, onPick, onClose, title = 'Pick a month', enabled }: { value: string; onPick: (month: string) => void; onClose: () => void; title?: string; /** Months that can be picked; the rest are greyed. All of them when left out. */ enabled?: (month: string) => boolean }) {
  const c = useTheme();
  const [year, setYear] = useState(Number(value.slice(0, 4)));
  return (
    <Sheet title={title} icon="calendar-outline" onClose={onClose}>
      <MonthStepper label={String(year)} onPrev={() => setYear(year - 1)} onNext={() => setYear(year + 1)} prevLabel="Previous year" nextLabel="Next year" />
      <View style={s.grid}>
        {MON.map((name, i) => {
          const v = `${year}-${String(i + 1).padStart(2, '0')}`;
          const on = v === value;
          const off = enabled ? !enabled(v) : false;
          return (
            <PressScale
              key={name}
              onPress={() => onPick(v)}
              disabled={off}
              accessibilityRole="button"
              accessibilityLabel={`${name} ${year}`}
              accessibilityState={{ selected: on, disabled: off }}
              style={{ width: '23%', opacity: off ? 0.35 : 1 }}
              innerStyle={{ minHeight: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : c.soft }}
            >
              <Text style={{ color: on ? c.onAccent : c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{name}</Text>
            </PressScale>
          );
        })}
      </View>
    </Sheet>
  );
}

/** The Budget month row: round ‹ › buttons with the month between them; tapping the month opens the grid. */
export function BudgetMonthBar({ label, onPrev, onNext, onOpen, prevDisabled = false, nextDisabled = false }: { label: string; onPrev: () => void; onNext: () => void; onOpen: () => void; prevDisabled?: boolean; nextDisabled?: boolean }) {
  const c = useTheme();
  const step = (text: string, name: string, onPress: () => void, disabled: boolean) => (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ disabled }} style={[s.step, { backgroundColor: c.soft, borderColor: c.line, opacity: disabled ? 0.4 : 1 }]}>
      <Text style={{ color: c.ink, fontSize: 20 }}>{text}</Text>
    </Pressable>
  );
  return (
    <View style={s.bar}>
      {step('‹', 'Previous month', onPrev, prevDisabled)}
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${label}, pick a month`} style={s.mid}>
        <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 17 }}>{label}</Text>
        <Ionicons name="chevron-down" size={16} color={c.ink} />
      </Pressable>
      {step('›', 'Next month', onNext, nextDisabled)}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mid: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  step: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
