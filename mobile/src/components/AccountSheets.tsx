import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ACCOUNT_COLORS, ACCOUNT_KINDS, creditOwed, type AccountKind } from '@/lib/accounts/v13';
import { money, parsePesos } from '@/lib/domain/money';
import { AccountTile } from '~/components/AccountTile';
import { CardStack, type StackAccount } from '~/components/CardStack';
import { Chip } from '~/components/ui';
import { useConfirm } from '~/components/Confirm';
import { SaveDeleteRow } from '~/components/SaveDeleteRow';
import { SlideSwitch } from '~/components/SlideSwitch';
import { Field, Input, Sheet, SheetActions } from '~/components/Sheet';
import type { AccountCard } from '~/lib/accounts';
import { addAccount, archiveAccount, editAccount, moveMoney, reconcileAccount } from '~/lib/accountsWrite';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

const KIND_LABEL: Record<AccountKind, string> = { debit: 'Debit', ewallet: 'E-wallet', savings: 'Savings', credit: 'Credit', cash: 'Cash' };

/** `onSaved` gets the words for the toast; the screen shows it once the sheet is gone. */
type Saved = (message: string) => void;

function useSave(onSaved: Saved) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<{ ok: true } | { error: string }>, message: string) => {
    setBusy(true);
    setProblem(null);
    const r = await fn();
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved(message);
  };
  return { problem, busy, run };
}

/** Type the balance your bank shows; the difference from the app's number is shown before you save. */
export function ReconcileSheet({ a, onClose, onSaved }: { a: AccountCard; onClose: () => void; onSaved: Saved }) {
  const c = useTheme();
  const { hide } = useHide();
  const [text, setText] = useState('');
  const { problem, busy, run } = useSave(onSaved);
  const owed = a.kind === 'credit';
  const shown = owed ? creditOwed(a.balance) : a.balance;
  const entered = text.trim() === '' ? undefined : parsePesos(text.trim());
  const diff = entered === undefined ? null : money(entered - shown);
  return (
    <Sheet title={`Reconcile ${a.name}`} icon="wallet-outline" subtitle="Match the app to what your bank shows." onClose={onClose}>
      <Field label={owed ? 'Amount you owe now (₱)' : 'Real balance (₱)'}>
        <Input value={text} onChangeText={setText} keyboardType="decimal-pad" placeholder="1,250.50" />
      </Field>
      <View style={[s.calc, { backgroundColor: c.soft }]}>
        <Row left="Balance in the app" right={peso(shown, hide)} />
        {diff !== null ? <Row left="Difference" right={diff === 0 ? 'None: it matches' : `${diff > 0 ? '+' : ''}${peso(diff, hide)}`} bold /> : null}
      </View>
      <SheetActions onClose={onClose} onSave={() => run(() => reconcileAccount(supabase, { accountId: a.id, balance: text }), `${a.name} reconciled.`)} busy={busy} saveLabel="Reconcile" problem={problem} />
    </Sheet>
  );
}

/** `to` is set when recording a card payment: the card is the target and the money comes from one of your other accounts. */
export function MoveSheet({ accounts, from, to, due, onClose, onSaved }: { accounts: AccountCard[]; from: AccountCard; to?: string; /** Paying a card: what "Pay in full" pays (centavos) and what that figure is. */ due?: { amount: number; label: string }; onClose: () => void; onSaved: Saved }) {
  const c = useTheme();
  const { hide } = useHide();
  const [fromId, setFromId] = useState(to ? (accounts.find((x) => x.id !== to && x.kind !== 'credit')?.id ?? '') : from.id);
  const [toId, setToId] = useState<string | null>(to ?? null);
  // Paying a card starts on "Pay in full" when there is something to pay.
  const [mode, setMode] = useState<'full' | 'part'>(to && due && due.amount > 0 ? 'full' : 'part');
  const [typed, setAmount] = useState('');
  const amount = mode === 'full' && due ? (due.amount / 100).toFixed(2) : typed;
  const { problem, busy, run } = useSave(onSaved);
  const stack = (x: AccountCard): StackAccount => ({
    id: x.id,
    name: x.name,
    kind: KIND_LABEL[x.kind as AccountKind] ?? x.kind,
    color: x.color,
    balanceText: x.kind === 'credit' ? `${peso(creditOwed(x.balance), hide)} owed` : peso(x.balance, hide),
  });
  const source = accounts.find((x) => x.id === fromId);
  const target = accounts.find((x) => x.id === toId && x.id !== fromId);
  const centavos = parsePesos(amount.trim()) ?? null;
  const after = (x: AccountCard, by: number) => {
    const balance = money(x.balance + by);
    return x.kind === 'credit' ? peso(creditOwed(balance), hide) : peso(balance, hide);
  };
  return (
    <Sheet title={to ? 'Record payment' : 'Move money'} icon="swap-horizontal-outline" subtitle={to ? 'Pay the card from another account.' : 'Move money between your accounts.'} onClose={onClose}>
      <CardStack label="From" value={fromId} onChange={setFromId} accounts={accounts.map(stack)} />
      <CardStack label="To" noneLabel="Pick an account" value={target?.id ?? null} onChange={(v) => setToId(v || null)} accounts={accounts.filter((x) => x.id !== fromId).map(stack)} />
      {to && due && due.amount > 0 ? (
        <SlideSwitch label="How much" value={mode} options={[{ value: 'full', label: 'Pay in full' }, { value: 'part', label: 'Pay partial' }]} onChange={(v) => setMode(v as 'full' | 'part')} />
      ) : null}
      {mode === 'full' && due ? (
        <View style={[s.calc, { backgroundColor: c.soft }]}>
          <Row left={due.label} right={peso(money(due.amount), hide)} bold />
        </View>
      ) : (
        <Field label="Amount (₱)">
          <Input value={typed} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
        </Field>
      )}
      {centavos !== null && centavos > 0 && source && target ? (
        <View style={[s.calc, { backgroundColor: c.soft }]}>
          <Row left={`${source.name}${source.kind === 'credit' ? ' owed' : ''} after`} right={after(source, -centavos)} />
          <Row left={`${target.name}${target.kind === 'credit' ? ' owed' : ''} after`} right={after(target, centavos)} bold />
        </View>
      ) : null}
      <SheetActions onClose={onClose} onSave={() => run(() => moveMoney(supabase, { from: fromId, to: target?.id ?? '', amount }), `Moved ${centavos === null ? 'the money' : peso(money(centavos), hide)} to ${target?.name ?? 'the other account'}.`)} busy={busy} saveLabel={to ? 'Record payment' : 'Move money'} problem={problem} />
    </Sheet>
  );
}

function Swatches({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  const c = useTheme();
  return (
    <View style={s.chips}>
      {ACCOUNT_COLORS.slice(0, 12).map((col) => (
        <Pressable
          key={col}
          onPress={() => onPick(col)}
          accessibilityRole="button"
          accessibilityLabel={`Colour ${col}`}
          accessibilityState={{ selected: value === col }}
          style={[s.swatch, { backgroundColor: col, borderColor: value === col ? c.ink : 'transparent' }]}
        />
      ))}
    </View>
  );
}

/** The card as it will look on the Accounts screen. */
function Preview({ name, kind, last4, color, balanceText, sub }: { name: string; kind: AccountKind; last4: string; color: string; balanceText: string; sub: string }) {
  return (
    <View style={s.preview} pointerEvents="none">
      <AccountTile name={name.trim() || 'New account'} kind={`${KIND_LABEL[kind] ?? kind}${last4 ? ` ·· ${last4}` : ''}`} color={color} fund={false} balanceText={balanceText} sub={sub} onPress={() => {}} />
    </View>
  );
}

export function AddAccountSheet({ onClose, onSaved }: { onClose: () => void; onSaved: Saved }) {
  const { hide } = useHide();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<AccountKind>('debit');
  const [opening, setOpening] = useState('');
  const [last4, setLast4] = useState('');
  const [color, setColor] = useState<string>(ACCOUNT_COLORS[0]);
  const [limit, setLimit] = useState('');
  const [statementDay, setStatementDay] = useState('');
  const [dueDay, setDueDay] = useState('');
  const { problem, busy, run } = useSave(onSaved);
  return (
    <Sheet title="Add account" icon="wallet-outline" subtitle="A bank, wallet, card or cash on hand." onClose={onClose}>
      <Preview name={name} kind={kind} last4={last4} color={color} balanceText={`${peso(money(parsePesos(opening.trim()) ?? 0), hide)}${kind === 'credit' ? ' owed' : ''}`} sub={kind === 'credit' ? 'owed' : 'Starting balance'} />
      <Field label="Name">
        <Input value={name} onChangeText={setName} maxLength={30} placeholder="Bank" />
      </Field>
      <Field label="Kind">
        <View style={s.chips}>
          {ACCOUNT_KINDS.map((k) => (
            <Chip key={k} label={KIND_LABEL[k]} on={kind === k} onPress={() => setKind(k)} />
          ))}
        </View>
      </Field>
      <Field label={kind === 'credit' ? 'Amount you owe now (₱)' : 'Opening balance (₱)'}>
        <Input value={opening} onChangeText={setOpening} keyboardType="decimal-pad" placeholder="0.00" />
      </Field>
      {kind === 'credit' ? (
        <>
          <Field label="Credit limit (₱)">
            <Input value={limit} onChangeText={setLimit} keyboardType="decimal-pad" placeholder="50,000" />
          </Field>
          <Field label="Statement day (1 to 31)">
            <Input value={statementDay} onChangeText={setStatementDay} keyboardType="number-pad" maxLength={2} />
          </Field>
          <Field label="Due day (1 to 31)">
            <Input value={dueDay} onChangeText={setDueDay} keyboardType="number-pad" maxLength={2} />
          </Field>
        </>
      ) : null}
      <Field label="Last four digits (optional)">
        <Input value={last4} onChangeText={setLast4} keyboardType="number-pad" maxLength={4} placeholder="0000" />
      </Field>
      <Field label="Colour">
        <Swatches value={color} onPick={setColor} />
      </Field>
      <SheetActions
        onClose={onClose}
        onSave={() => run(() => addAccount(supabase, { name, kind, opening, last4, color, creditLimit: limit, statementDay, dueDay }), `${name.trim()} added.`)}
        busy={busy}
        saveLabel="Add"
        problem={problem}
      />
    </Sheet>
  );
}

export function EditAccountSheet({ a, onClose, onSaved }: { a: AccountCard; onClose: () => void; onSaved: Saved }) {
  const { hide } = useHide();
  const [name, setName] = useState(a.name);
  const [institution, setInstitution] = useState(a.institution ?? '');
  const [last4, setLast4] = useState(a.last4 ?? '');
  const [color, setColor] = useState(a.color);
  const { problem, busy, run } = useSave(onSaved);
  const ask = useConfirm();
  const owed = a.kind === 'credit';
  return (
    <Sheet title={`Edit ${a.name}`} icon="wallet-outline" subtitle="Name, bank, last digits and colour." onClose={onClose}>
      <Preview name={name} kind={a.kind as AccountKind} last4={last4} color={color} balanceText={`${peso(owed ? creditOwed(a.balance) : a.balance, hide)}${owed ? ' owed' : ''}`} sub={institution.trim() || 'Balance now'} />
      <Field label="Name">
        <Input value={name} onChangeText={setName} maxLength={30} />
      </Field>
      <Field label="Bank or wallet (optional)">
        <Input value={institution} onChangeText={setInstitution} maxLength={40} />
      </Field>
      <Field label="Last four digits">
        <Input value={last4} onChangeText={setLast4} keyboardType="number-pad" maxLength={4} />
      </Field>
      <Field label="Colour">
        <Swatches value={color} onPick={setColor} />
      </Field>
      <SaveDeleteRow
        onSave={() => run(() => editAccount(supabase, { id: a.id, name, institution, last4, color }), `${name.trim()} saved.`)}
        busy={busy}
        problem={problem}
        side={{
          label: 'Archive',
          danger: true,
          onPress: async () => {
            if (await ask({ title: `Archive ${a.name}?`, goes: 'It leaves your accounts and the pickers.', stays: 'Its transactions are kept.', confirmLabel: 'Archive', danger: true })) void run(() => archiveAccount(supabase, a.id), `${a.name} archived.`);
          },
        }}
      />
    </Sheet>
  );
}

function Row({ left, right, bold }: { left: string; right: string; bold?: boolean }) {
  const c = useTheme();
  return (
    <View style={s.row}>
      <Text style={{ flex: 1, color: bold ? c.ink : c.muted, fontFamily: bold ? fonts.bodyBold : fonts.body, fontSize: 14 }}>{left}</Text>
      <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>{right}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  calc: { borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 4 },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 3 },
  preview: { flexDirection: 'row', justifyContent: 'center' },
});
