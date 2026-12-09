import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppSwitch } from '~/components/AppSwitch';
import { useConfirm } from '~/components/Confirm';
import { Dropdown } from '~/components/Dropdown';
import { SaveDeleteRow } from '~/components/SaveDeleteRow';
import { Field, Input, Sheet } from '~/components/Sheet';
import { SlideSwitch } from '~/components/SlideSwitch';
import { formatPesos, money, parsePesos } from '@/lib/domain/money';
import type { Fund } from '@/lib/engine/types';
import type { FedBy } from '@/lib/budget/fund-link';
import { archiveFund, saveFund } from '~/lib/fundsWrite';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useSheetRun } from '~/lib/useSheetRun';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const COLORS = ['#34D399', '#7FA8FF', '#F6C453', '#C4A0FF', '#5CD0E6', '#F28BC8', '#FF8A8A', '#93A5BD'];
const RULES: { value: Fund['rule']; label: string }[] = [
  { value: 'steps', label: 'Fill in steps' },
  { value: 'cap', label: 'Fill to cap' },
  { value: 'reset', label: 'Reset each year' },
  { value: 'fixed', label: 'Fixed monthly' },
];

const pesos = (m: number | null | undefined) => (m == null ? '' : formatPesos(money(m), { symbol: false }));
const parse = (t: string): number | null => (t.trim() === '' ? null : (parsePesos(t.trim()) ?? -1));

/** The web's fund editor as a sheet: create or edit a fund. Save is on the left, Archive (red tint) to its right. */
export function FundEditorSheet({ fund, color, accounts, planFund, fed = [], onClose, onSaved }: { /** The budget lines that belong to this fund. */ fed?: FedBy[]; fund: Fund | null; color: string | null; accounts: { id: string; name: string }[]; /** The fund the payroll savings plan feeds now, if any. */ planFund: { id: string; name: string } | null; onClose: () => void; onSaved: (message?: string) => void }) {
  const c = useTheme();
  const ask = useConfirm();
  const [name, setName] = useState(fund?.name ?? '');
  const [col, setCol] = useState<string | null>(color);
  const [rule, setRule] = useState<Fund['rule']>(fund?.rule ?? 'cap');
  const [target, setTarget] = useState(pesos(fund?.target));
  const [tranches, setTranches] = useState((fund?.tranches ?? []).map((t) => formatPesos(t, { symbol: false })).join(', '));
  const [maxPer, setMaxPer] = useState(pesos(fund?.maxPerMonth));
  const [fixed, setFixed] = useState(pesos(fund?.fixedAmount));
  const [resetMonth, setResetMonth] = useState(fund?.resetMonth ?? 1);
  const [source, setSource] = useState<'linked' | 'typed'>(fund?.linkedAccountId ? 'linked' : 'typed');
  const [linked, setLinked] = useState<string | null>(fund?.linkedAccountId ?? null);
  const [share, setShare] = useState(fund?.shareBp ? String(fund.shareBp / 100) : '');
  const [start, setStart] = useState(pesos(fund?.startBalance));
  // "The payroll savings plan goes into this fund": only one fund can have it.
  const [linkPlan, setLinkPlan] = useState(!!fund && planFund?.id === fund.id);
  const [topUp, setTopUp] = useState(!!fund?.topUp);
  const { problem, busy, run } = useSheetRun(onSaved);

  const pickSource = (v: string) => {
    setSource(v as 'linked' | 'typed');
    if (v === 'linked' && !linked) setLinked(accounts[0]?.id ?? null);
  };
  const isLinked = source === 'linked' && linked !== null;

  const payload = () => ({
    id: fund?.id,
    name,
    color: col,
    rule,
    target: parse(target),
    tranches: rule === 'steps' ? tranches.split(',').map((t) => parsePesos(t.trim()) ?? -1) : null,
    maxPerMonth: parse(maxPer),
    fixedAmount: rule === 'fixed' ? parse(fixed) : null,
    resetMonth: rule === 'reset' ? resetMonth : null,
    linkedAccountId: isLinked ? linked : null,
    shareBp: isLinked && share.trim() !== '' ? Math.round(Number(share) * 100) : null,
    startBalance: isLinked ? null : parse(start),
    linkPlan,
    topUp: fed.length > 0 ? topUp : undefined,
  });

  return (
    <Sheet title={fund ? `Edit ${fund.name}` : 'New fund'} icon="flag-outline" iconColor={col ?? undefined} onClose={onClose}>
      <Field label="Name">
        <Input value={name} onChangeText={setName} maxLength={40} />
      </Field>
      <Field label="Colour">
        <View style={s.dots}>
          {COLORS.map((x) => (
            <Pressable key={x} onPress={() => setCol(x)} accessibilityRole="button" accessibilityLabel={`Colour ${x}`} accessibilityState={{ selected: col === x }} hitSlop={6} style={[s.dot, { backgroundColor: x, borderColor: col === x ? c.ink : 'transparent' }]} />
          ))}
        </View>
      </Field>
      {fed.length > 0 ? (
        <Field label="Fed by your budget">
          {fed.map((x, i) => (
            <Text key={i} style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{x.line} in {x.budget}: {x.amount}</Text>
          ))}
          <View style={s.between}>
            <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13, flex: 1 }}>
              Also top up from shared savings. {topUp ? 'It gets its budget lines, then takes shared and bonus savings by how it fills, in every month.' : 'Off: it gets its budget lines, plus bonus savings in the months the budget in use has a line for it. No shared savings.'}
            </Text>
            <AppSwitch value={topUp} onValueChange={setTopUp} label="Also top up from shared savings" />
          </View>
        </Field>
      ) : null}
      <SlideSwitch label="Where the balance comes from" value={source} options={[{ value: 'linked', label: 'Linked account' }, { value: 'typed', label: 'Typed in' }]} onChange={pickSource} />
      {source === 'linked' ? (
        accounts.length > 0 ? (
          <>
            <Field label="Account">
              <Dropdown showLabel={false} label="Account" value={linked ?? ''} options={accounts.map((a) => ({ value: a.id, label: a.name }))} onChange={setLinked} />
            </Field>
            <Field label="Share of it (%)">
              <Input value={share} onChangeText={setShare} keyboardType="decimal-pad" placeholder="100" />
            </Field>
          </>
        ) : (
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>No accounts yet. Add one under Accounts, or type the balance in.</Text>
        )
      ) : (
        <Field label="Starting balance (₱, optional)">
          <Input value={start} onChangeText={setStart} keyboardType="decimal-pad" />
        </Field>
      )}
      <View style={s.between}>
        <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14, flex: 1 }}>Payroll savings plan goes into this fund</Text>
        <AppSwitch value={linkPlan} onValueChange={setLinkPlan} label="Payroll savings plan goes into this fund" />
      </View>
      {linkPlan ? (
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
          It goes in full. This fund never resets and gets none of your general savings. Only one fund can have it{planFund && planFund.id !== fund?.id ? `; this moves it from ${planFund.name}` : ''}.
        </Text>
      ) : null}
      <Field label="Fill rule">
        <Dropdown showLabel={false} label="Fill rule" value={rule} options={RULES} onChange={setRule} />
      </Field>
      {rule === 'steps' ? (
        <Field label="Tranches (₱, comma separated; the last repeats)">
          <Input value={tranches} onChangeText={setTranches} placeholder="100,000, 50,000" />
        </Field>
      ) : null}
      {rule === 'fixed' ? (
        <Field label="Fixed amount a month (₱)">
          <Input value={fixed} onChangeText={setFixed} keyboardType="decimal-pad" />
        </Field>
      ) : null}
      {rule === 'reset' ? (
        <Field label="Starts again in">
          <Dropdown showLabel={false} label="Starts again in" value={String(resetMonth)} options={MON.map((m, i) => ({ value: String(i + 1), label: m }))} onChange={(v) => setResetMonth(Number(v))} />
        </Field>
      ) : null}
      <Field label={rule === 'steps' ? 'Hard cap (₱, optional)' : rule === 'cap' ? 'Cap (₱, empty = no cap)' : rule === 'fixed' ? 'Cap (₱, optional)' : 'Target (₱)'}>
        <Input value={target} onChangeText={setTarget} keyboardType="decimal-pad" />
      </Field>
      <Field label="Most per month (optional, ₱)">
        <Input value={maxPer} onChangeText={setMaxPer} keyboardType="decimal-pad" />
      </Field>
      <SaveDeleteRow
        onSave={() => run(() => saveFund(supabase, payload()), 'Fund saved.')}
        busy={busy}
        problem={problem}
        saveLabel="Save fund"
        side={
          fund
            ? {
                label: 'Archive',
                danger: true,
                onPress: async () => {
                  if (await ask({ title: 'Archive this fund?', goes: 'It leaves the forecast.', confirmLabel: 'Archive', danger: true })) void run(() => archiveFund(supabase, fund.id), 'Fund archived.');
                },
              }
            : undefined
        }
      />
    </Sheet>
  );
}

const s = StyleSheet.create({
  dots: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'center' },
  dot: { width: 30, height: 30, borderRadius: 15, borderWidth: 3 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
});
