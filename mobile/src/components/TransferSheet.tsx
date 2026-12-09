import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { creditOwed } from '@/lib/accounts/v13';
import { money, parsePesos } from '@/lib/domain/money';
import { CardStack, type StackAccount } from '~/components/CardStack';
import { Field, Input, Sheet, SheetActions } from '~/components/Sheet';
import type { AccountCard } from '~/lib/accounts';
import { moveMoney } from '~/lib/accountsWrite';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

const KIND: Record<string, string> = { ewallet: 'E-wallet', debit: 'Debit', savings: 'Savings', credit: 'Credit', cash: 'Cash' };

/** Transfer between two of your accounts: Amount first, then From and To as the account card stack, then Transfer. */
export function TransferSheet({ accounts, onClose, onSaved }: { accounts: AccountCard[]; onClose: () => void; onSaved: (message: string) => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const [amount, setAmount] = useState('');
  const [fromId, setFromId] = useState(accounts.find((x) => x.kind !== 'credit')?.id ?? accounts[0]?.id ?? '');
  const [toId, setToId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stack = (x: AccountCard): StackAccount => ({
    id: x.id,
    name: x.name,
    kind: KIND[x.kind] ?? x.kind,
    color: x.color,
    balanceText: x.kind === 'credit' ? `${peso(creditOwed(x.balance), hide)} owed` : peso(x.balance, hide),
  });
  const source = accounts.find((x) => x.id === fromId);
  const target = accounts.find((x) => x.id === toId && x.id !== fromId);
  const centavos = parsePesos(amount.trim()) ?? null;
  const after = (x: AccountCard, by: number) => {
    const balance = money(x.balance + by);
    return peso(x.kind === 'credit' ? creditOwed(balance) : balance, hide);
  };
  const go = async () => {
    setBusy(true);
    setProblem(null);
    const r = await moveMoney(supabase, { from: fromId, to: target?.id ?? '', amount });
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved(`Transferred ${centavos === null ? 'the money' : peso(money(centavos), hide)} to ${target?.name ?? 'the other account'}.`);
  };
  return (
    <Sheet title="Transfer" icon="swap-horizontal-outline" onClose={onClose}>
      <Field label="Amount (₱)">
        <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
      </Field>
      <CardStack label="From" value={fromId} onChange={setFromId} accounts={accounts.map(stack)} />
      <CardStack label="To" noneLabel="Pick an account" value={target?.id ?? null} onChange={(v) => setToId(v || null)} accounts={accounts.filter((x) => x.id !== fromId).map(stack)} />
      {centavos !== null && centavos > 0 && source && target ? (
        <View style={[s.calc, { backgroundColor: c.soft }]}>
          <Row left={`${source.name}${source.kind === 'credit' ? ' owed' : ''} after`} right={after(source, -centavos)} />
          <Row left={`${target.name}${target.kind === 'credit' ? ' owed' : ''} after`} right={after(target, centavos)} bold />
        </View>
      ) : null}
      <SheetActions onSave={() => void go()} busy={busy} saveLabel="Transfer" problem={problem} />
    </Sheet>
  );
}

function Row({ left, right, bold }: { left: string; right: string; bold?: boolean }) {
  const c = useTheme();
  return (
    <View style={s.row}>
      <Text style={{ color: bold ? c.ink : c.muted, fontFamily: bold ? fonts.bodyBold : fonts.body, fontSize: 14 }}>{left}</Text>
      <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{right}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  calc: { borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 4 },
});
