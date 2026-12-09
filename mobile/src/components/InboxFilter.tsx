import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { addMonths, makeDate, monthOf, periodFor, periodOf, type CutoffSettings, type IsoDate } from '@/lib/domain/dates';
import { DateInput } from '~/components/DateInput';
import { Dropdown } from '~/components/Dropdown';
import { PressScale } from '~/components/PressScale';
import { Sheet } from '~/components/Sheet';
import { fonts, useTheme } from '~/lib/theme';

export interface Filter {
  date: 'any' | 'cutoff' | 'lastcutoff' | 'month' | 'lastmonth' | 'pick';
  from: string;
  to: string;
  /** An account id, or 'all'. */
  account: string;
  /** A category id, or 'all'. */
  category: string;
}

export const NO_FILTER: Filter = { date: 'any', from: '', to: '', account: 'all', category: 'all' };

export const isFiltered = (f: Filter) => f.date !== 'any' || f.account !== 'all' || f.category !== 'all';

/** The first and last day the Date choice covers; null ends are open. */
export function dateRange(f: Filter, today: IsoDate, cutoffs: CutoffSettings): { from: string | null; to: string | null } {
  if (f.date === 'cutoff' || f.date === 'lastcutoff') {
    const cur = periodOf(today, cutoffs);
    const p = f.date === 'cutoff' ? cur : cur.which === 1 ? periodFor(addMonths(monthOf(cur.start), -1), 2, cutoffs) : periodFor(monthOf(cur.start), 1, cutoffs);
    return { from: p.start, to: p.end };
  }
  if (f.date === 'month' || f.date === 'lastmonth') {
    const ym = f.date === 'month' ? monthOf(today) : addMonths(monthOf(today), -1);
    return { from: makeDate(ym, 1), to: makeDate(ym, 31) };
  }
  if (f.date === 'pick') return { from: f.from || null, to: f.to || null };
  return { from: null, to: null };
}

const DATES = [
  { value: 'any', label: 'Any date' },
  { value: 'cutoff', label: 'This cutoff' },
  { value: 'lastcutoff', label: 'Last cutoff' },
  { value: 'month', label: 'This month' },
  { value: 'lastmonth', label: 'Last month' },
  { value: 'pick', label: 'Pick dates' },
];

/** Date, account and category for the All list. Show N applies them; Clear all resets. */
export function FilterSheet({ value, accounts, categories, count, onApply, onClose }: { value: Filter; accounts: { id: string; name: string }[]; categories: { id: string; name: string }[]; count: (f: Filter) => number; onApply: (f: Filter) => void; onClose: () => void }) {
  const c = useTheme();
  const [f, setF] = useState<Filter>(value);
  return (
    <Sheet
      title="Filter"
      icon="funnel-outline"
      onClose={onClose}
      footer={
        <View style={s.foot}>
          <PressScale onPress={() => setF(NO_FILTER)} accessibilityRole="button" innerStyle={[s.btn, { backgroundColor: c.soft, paddingHorizontal: 20 }]}>
            <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>Clear all</Text>
          </PressScale>
          <PressScale onPress={() => onApply(f)} accessibilityRole="button" style={{ flex: 1 }} innerStyle={[s.btn, { backgroundColor: c.accent }]}>
            <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>Show {count(f)}</Text>
          </PressScale>
        </View>
      }
    >
      <Dropdown label="Date" value={f.date as string} options={DATES} onChange={(v) => setF({ ...f, date: v as Filter['date'] })} />
      {f.date === 'pick' ? (
        <>
          <DateInput label="From" value={f.from} onChange={(v) => setF({ ...f, from: v })} max={f.to || undefined} />
          <DateInput label="To" value={f.to} onChange={(v) => setF({ ...f, to: v })} min={f.from || undefined} />
        </>
      ) : null}
      <Dropdown label="Account" value={f.account} options={[{ value: 'all', label: 'All' }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]} onChange={(v) => setF({ ...f, account: v })} />
      <Dropdown label="Category" value={f.category} options={[{ value: 'all', label: 'All' }, ...categories.map((x) => ({ value: x.id, label: x.name }))]} onChange={(v) => setF({ ...f, category: v })} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  foot: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 8 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
