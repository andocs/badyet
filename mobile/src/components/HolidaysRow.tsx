import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { applyHolidayChanges, saveHoliday, type HolidayChange } from '@/lib/holidays/store';
import { holidayDay, holidayPage, holidayRows, holidayYears, HOLIDAYS_PER_PAGE, nextHoliday, type HolidayRow } from '@/lib/holidays/view';
import { DateInput } from '~/components/DateInput';
import { MonthStepper } from '~/components/MonthStepper';
import { SaveDeleteRow } from '~/components/SaveDeleteRow';
import { Field, Input, Sheet } from '~/components/Sheet';
import { useToast } from '~/components/Toast';
import { Card, Label } from '~/components/ui';
import { todayManila } from '@/lib/plans/validate';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

const STATE = { 'built-in': 'Built-in', added: 'Added', off: 'Working day' } as const;
type Open = 'list' | 'add' | HolidayRow | null;

/** The holiday list on Settings: paydays move earlier and card due dates later around these days. */
export function HolidaysRow() {
  const c = useTheme();
  const toast = useToast();
  const today = todayManila();
  const [changes, setChanges] = useState<HolidayChange[]>([]);
  const [open, setOpen] = useState<Open>(null);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [date, setDate] = useState<string>(today);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Read again whenever Settings comes into view, and after each save.
  const [round, setRound] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      void applyHolidayChanges(supabase).then((x) => {
        if (live && round >= 0) setChanges(x);
      });
      return () => {
        live = false;
      };
    }, [round, setChanges]),
  );

  const years = holidayYears(changes);
  const rows = holidayRows(year, changes);
  // null = the page holding the next holiday.
  const [page, setPage] = useState<number | null>(null);
  const list = holidayPage(rows, page, today);
  const toYear = (y: number) => {
    setYear(y);
    setPage(null);
  };
  const next = nextHoliday(today, changes);
  const show = (to: Open) => {
    setProblem(null);
    setOpen(to);
  };
  const save = async (input: { date: string; action: 'add' | 'off' | 'reset'; name?: string }, done: string) => {
    setBusy(true);
    setProblem(null);
    const r = await saveHoliday(supabase, input);
    setBusy(false);
    if ('error' in r) return setProblem(r.error);
    setRound((n) => n + 1);
    setName('');
    setYear(Number(input.date.slice(0, 4)));
    // Jump to the page with the day just added.
    if (input.action === 'add') setPage(Math.floor(holidayRows(Number(input.date.slice(0, 4)), changes).filter((h) => h.date < input.date).length / HOLIDAYS_PER_PAGE));
    setOpen('list');
    toast(done);
  };
  const row = typeof open === 'object' ? open : null;

  return (
    <>
      <Pressable onPress={() => show('list')} accessibilityRole="button" accessibilityLabel="Holidays">
        <Card>
          <Label>Holidays</Label>
          <View style={s.between}>
            <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{next ? `Next: ${holidayDay(next.date)}, ${next.name}` : 'None listed ahead'}</Text>
            <Text style={{ color: c.muted, fontSize: 18 }}>›</Text>
          </View>
        </Card>
      </Pressable>

      {open === 'list' ? (
        <Sheet title="Holidays" icon="calendar-outline" onClose={() => show(null)} footer={<SaveDeleteRow onSave={() => show('add')} saveLabel="+ Add holiday" />}>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>Paydays move to the working day before; card due dates to the next working day.</Text>
          <MonthStepper label={String(year)} prevLabel="Previous year" nextLabel="Next year" prevDisabled={year <= years[0]!} nextDisabled={year >= years[years.length - 1]!} onPrev={() => toYear(year - 1)} onNext={() => toYear(year + 1)} />
          <View>
            {rows.length === 0 ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>No holidays listed for this year yet.</Text> : null}
            {list.shown.map((h) => {
              const off = h.state === 'off';
              const struck = off ? ({ textDecorationLine: 'line-through', color: c.muted } as const) : null;
              return (
                <Pressable key={h.date} onPress={() => show(h)} accessibilityRole="button" accessibilityLabel={`${h.name}, ${holidayDay(h.date)}, ${STATE[h.state]}`} style={[s.line, { borderTopColor: c.line }]}>
                  <Text style={[s.day, { color: c.ink, fontFamily: fonts.displayBold }, struck]}>{holidayDay(h.date)}</Text>
                  <Text style={[{ flex: 1, color: c.ink, fontFamily: fonts.body, fontSize: 14 }, struck]}>{h.name}</Text>
                  <View style={[s.pill, { backgroundColor: h.state === 'added' ? c.tint : c.soft }]}>
                    <Text style={{ color: h.state === 'added' ? c.accentText : c.muted, fontFamily: fonts.bodyBold, fontSize: 11 }}>{STATE[h.state]}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          {list.pages > 1 ? <MonthStepper label={`${list.from}–${list.to} of ${list.total}`} prevLabel="Previous holidays" nextLabel="More holidays" prevDisabled={list.page === 0} nextDisabled={list.page >= list.pages - 1} onPrev={() => setPage(list.page - 1)} onNext={() => setPage(list.page + 1)} /> : null}
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Eid’l Fitr and Eid’l Adha are announced later: add them here.</Text>
        </Sheet>
      ) : null}

      {open === 'add' ? (
        <Sheet title="Add holiday" icon="calendar-outline" onClose={() => show('list')} footer={<SaveDeleteRow onSave={() => void save({ date, action: 'add', name }, 'Holiday added.')} busy={busy} problem={problem} saveLabel="Add holiday" />}>
          <Field label="Date">
            <DateInput label="Date" value={date} onChange={setDate} />
          </Field>
          <Field label="Name">
            <Input value={name} onChangeText={setName} maxLength={60} placeholder="Eid’l Fitr, company holiday…" />
          </Field>
        </Sheet>
      ) : null}

      {row ? (
        <Sheet title={row.name} subtitle={`${holidayDay(row.date)} ${row.date.slice(0, 4)} · ${row.state === 'added' ? 'added by you' : 'built-in'}`} icon="calendar-outline" onClose={() => show('list')}>
          {problem ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
          <Pressable
            disabled={busy}
            accessibilityRole="button"
            onPress={() => void save({ date: row.date, action: row.state === 'built-in' ? 'off' : 'reset' }, row.state === 'built-in' ? 'Now counted as a working day.' : row.state === 'off' ? 'Restored as a holiday.' : 'Holiday removed.')}
            style={[s.button, { backgroundColor: row.state === 'off' ? c.accent : c.errTint, opacity: busy ? 0.6 : 1 }]}
          >
            <Text style={{ color: row.state === 'off' ? c.onAccent : c.err, fontFamily: fonts.bodyBold, fontSize: 15 }}>{row.state === 'off' ? 'Restore as a holiday' : row.state === 'added' ? 'Remove' : 'Count as a working day'}</Text>
          </Pressable>
        </Sheet>
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, minHeight: 48 },
  day: { width: 82, fontSize: 13 },
  pill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  button: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
