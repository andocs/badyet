import { useCallback, useMemo, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { isoDate, nextPayday } from '@/lib/domain/dates';
import { cutoffSettingsFromPaydays } from '@/lib/engine/months';
import { applyHolidayChanges } from '@/lib/holidays/store';
import { holidayDay } from '@/lib/holidays/view';
import { todayManila } from '@/lib/plans/validate';
import { AppSwitch } from '~/components/AppSwitch';
import { Dropdown } from '~/components/Dropdown';
import { Sheet, SheetActions } from '~/components/Sheet';
import { useToast } from '~/components/Toast';
import { Body, Card, Chip, Label } from '~/components/ui';
import { applyAllowlist } from '~/lib/allowlist';
import { setUsualOfficeDays } from '~/lib/budgetOps';
import { loadCapture, saveGmailAlert } from '~/lib/capture';
import { EXPORTS, exportCsv } from '~/lib/exportData';
import { useSession } from '~/lib/session';
import { savePaydays } from '~/lib/settingsWrite';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const DAYS = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: ord(i + 1) }));
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const NAME = (n: string) => n.replace(/_v2$/, '').replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());

/** A settings card that opens a sheet: label, current value and a chevron. */
function RowCard({ label, value, note, onPress, hint }: { label: string; value: string; note?: string; onPress: () => void; hint: string }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={hint}>
      <Card>
        <Label>{label}</Label>
        <View style={s.between}>
          <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{value}</Text>
          <Text style={{ color: c.muted, fontSize: 18 }}>›</Text>
        </View>
        {note ? <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{note}</Text> : null}
      </Card>
    </Pressable>
  );
}

/** Who is signed in: the email (read-only) and Sign out, in a sheet. */
export function AccountRow() {
  const c = useTheme();
  const { session } = useSession();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const email = session?.user.email ?? 'unknown';
  async function signOut() {
    setBusy(true);
    await supabase.auth.signOut();
    setBusy(false);
  }
  return (
    <>
      <RowCard label="Account" value={email} onPress={() => setOpen(true)} hint="Account" />
      {open ? (
        <Sheet title="Account" icon="person-outline" onClose={() => setOpen(false)}>
          <View style={{ gap: 6 }}>
            <Label>Email</Label>
            <View style={{ minHeight: 48, borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: c.soft }}>
              <Text selectable accessibilityLabel="Email" style={{ color: c.muted, fontFamily: fonts.body, fontSize: 15 }}>{email}</Text>
            </View>
          </View>
          <SheetActions onSave={() => void signOut()} busy={busy} saveLabel="Sign out" />
        </Sheet>
      ) : null}
    </>
  );
}

/** The two paydays. Tap to change them in a sheet with two dropdowns. */
export function PaydaysRow() {
  const [first, setFirst] = useState('10');
  const [second, setSecond] = useState('25');
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      void applyHolidayChanges(supabase)
        .then(() => supabase.from('user_settings').select('first_payday_day, second_payday_day').maybeSingle())
        .then(({ data }) => {
          if (!live || !data) return;
          setFirst(String(data.first_payday_day));
          setSecond(String(data.second_payday_day));
        });
      return () => {
        live = false;
      };
    }, []),
  );

  async function save() {
    setBusy(true);
    setProblem(null);
    const r = await savePaydays(supabase, { first: Number(first), second: Number(second) });
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else setOpen(false);
  }

  const a = Number(first);
  const b = Number(second);
  const c = useTheme();
  return (
    <>
      <RowCard label="Paydays" value={`${ord(a)} and ${ord(b)}`} note={`Next: ${holidayDay(nextPayday(isoDate(todayManila()), cutoffSettingsFromPaydays(a, b)).date)}`} onPress={() => setOpen(true)} hint="Change paydays" />
      {open ? (
        <Sheet title="Paydays" icon="calendar-outline" onClose={() => setOpen(false)}>
          <Dropdown label="First payday" value={first} options={DAYS} onChange={setFirst} />
          <Dropdown label="Second payday" value={second} options={DAYS} onChange={setSecond} />
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Cutoffs run payday to payday: paid the {ord(a)} covers the {ord(a + 1)} to the {ord(Math.max(1, b - 1))}. A payday on a weekend or holiday is paid the working day before.</Text>
          <SheetActions onSave={save} busy={busy} problem={problem} saveLabel="Save paydays" />
        </Sheet>
      ) : null}
    </>
  );
}

/** The weekdays you usually go to the office. Tap to change them in a sheet. */
export function OfficeDaysRow() {
  const c = useTheme();
  const [days, setDays] = useState<number[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      void supabase
        .from('user_settings')
        .select('office_days')
        .maybeSingle()
        .then(({ data }) => {
          if (live && data) setDays((data.office_days as number[] | null) ?? []);
        });
      return () => {
        live = false;
      };
    }, []),
  );

  async function save() {
    setBusy(true);
    setProblem(null);
    const r = await setUsualOfficeDays(supabase, picked);
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else {
      setDays(picked);
      setOpen(false);
    }
  }

  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return (
    <>
      <RowCard
        label="Office days"
        value={days.length ? [...days].sort().map((d) => names[d - 1]).join(', ') : 'None'}
        onPress={() => {
          setPicked(days);
          setOpen(true);
        }}
        hint="Change office days"
      />
      {open ? (
        <Sheet title="Office days" icon="calendar-outline" subtitle="Usual office days" onClose={() => setOpen(false)}>
          <View style={s.chips}>
            {DOW.map((d, i) => (
              <Chip key={d} label={d} on={picked.includes(i + 1)} onPress={() => setPicked((p) => (p.includes(i + 1) ? p.filter((x) => x !== i + 1) : [...p, i + 1]))} />
            ))}
          </View>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>Tap a day you went in outside your usual days. Those days are counted on the Budget screen.</Text>
          <SheetActions onSave={save} busy={busy} problem={problem} />
        </Sheet>
      ) : null}
    </>
  );
}

/** Your data as CSV: a switch per table, then share each chosen one (to Drive, email, a spreadsheet app). Never raw notification text. */
export function ExportRow() {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(EXPORTS.map((n) => [n, true])));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = useMemo(() => EXPORTS.filter((n) => on[n]), [on]);

  async function download() {
    setBusy(true);
    setProblem(null);
    const empty: string[] = [];
    for (const name of chosen) {
      const r = await exportCsv(supabase, name);
      if ('error' in r) {
        setProblem(r.error);
        break;
      }
      if (r.csv === '') {
        empty.push(NAME(name));
        continue;
      }
      try {
        await Share.share({ title: `badyet-${name}.csv`, message: r.csv });
      } catch {
        setProblem('Could not open the share sheet.');
        break;
      }
    }
    if (empty.length) setProblem((p) => p ?? `Nothing to export in: ${empty.join(', ')}.`);
    setBusy(false);
  }

  return (
    <>
      <RowCard label="Your data" value="Export your data" note="CSV files with only your own rows." onPress={() => setOpen(true)} hint="Export your data" />
      {open ? (
        <Sheet title="Export your data" icon="download-outline" subtitle="One CSV for each table" onClose={() => setOpen(false)}>
          <View>
            {EXPORTS.map((n) => (
              <View key={n} style={[s.between, { paddingVertical: 6, borderTopWidth: 1, borderTopColor: c.line }]}>
                <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{NAME(n)}</Text>
                <AppSwitch value={!!on[n]} onValueChange={(v) => setOn((cur) => ({ ...cur, [n]: v }))} label={NAME(n)} />
              </View>
            ))}
          </View>
          <SheetActions onSave={() => void download()} busy={busy} problem={problem} saveLabel={chosen.length ? 'Download selected' : 'Pick a table first'} />
        </Sheet>
      ) : null}
    </>
  );
}

/** Whether the Gmail app's notifications make the app look at your new bank emails. */
export function GmailAlertCard() {
  const c = useTheme();
  const { session } = useSession();
  const toast = useToast();
  const [on, setOn] = useState(false);
  const [ready, setReady] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      void loadCapture(supabase)
        .then((d) => {
          if (!live) return;
          setOn(d.gmailAlert);
          setReady(!d.missing);
        })
        .catch(() => {});
      return () => {
        live = false;
      };
    }, []),
  );

  async function toggle(next: boolean) {
    if (!session) return;
    setOn(next);
    const r = await saveGmailAlert(supabase, session.user.id, next);
    if ('error' in r) {
      setOn(!next);
      return toast(`Not saved. ${r.error}`, 'bad');
    }
    void loadCapture(supabase).then((d) => applyAllowlist(d.configs, d.gmailAlert, d.rules)).catch(() => {});
  }

  return (
    <Card>
      <View style={s.between}>
        <View style={{ flex: 1 }}>
          <Label>Gmail</Label>
          <Body bold>Check Gmail when Gmail notifies</Body>
        </View>
        <AppSwitch value={on} onValueChange={(v) => void toggle(v)} disabled={!ready} label="Check Gmail when Gmail notifies" />
      </View>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>The notification itself is never read.</Text>
    </Card>
  );
}

const s = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
