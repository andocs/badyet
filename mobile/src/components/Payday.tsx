import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { Money } from '@/lib/domain/money';
import { recordPay, saveNowCategories } from '@/lib/pay/payday';
import { Body, Chip } from '~/components/ui';
import { Sheet, SheetActions } from '~/components/Sheet';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { CardStack, type StackAccount } from '~/components/CardStack';
import { AnswerRow, AnswerShell } from '~/components/ReminderSheet';

/** "Pay arrived?", answered as on the web: Yes, all of it / Edit payslip / Not yet, then the account it went into. */
export function PaydaySheet({ payday, stack, first = 'ask', onEdit, onClose, onSaved }: {
  payday: { amount: Money; month: string; cutoff: 'first' | 'second'; bonuses: string[]; accountId: string | null };
  stack: StackAccount[];
  /** 'acct' when coming back from the payslip builder. */
  first?: 'ask' | 'acct';
  onEdit: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const c = useTheme();
  const own = stack.filter((a) => a.kind !== 'credit');
  const [step, setStep] = useState(first);
  const [account, setAccount] = useState<string | null>(() => (own.find((a) => a.id === payday.accountId) ?? own[0])?.id ?? null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const note = { color: c.muted, fontFamily: fonts.body, fontSize: 13, textAlign: 'center' } as const;

  const save = async () => {
    if (!account) return setProblem('Pick the account the pay went into.');
    setBusy(true);
    const r = await recordPay(supabase, { accountId: account, amount: (payday.amount / 100).toFixed(2) });
    setBusy(false);
    if ('error' in r) return setProblem(r.error);
    onSaved();
  };

  return (
    <AnswerShell
      icon="cash-outline"
      title="Pay arrived?"
      sub={`${payday.cutoff === 'first' ? '1st' : '2nd'} cutoff${payday.bonuses.length > 0 ? ` · with ${payday.bonuses.join(', ')}` : ''}`}
      first={step === 'ask'}
      label="coming in"
      amount={payday.amount}
      question={step === 'ask' ? 'Did the pay arrive?' : 'Where did it arrive?'}
      onBack={() => setStep('ask')}
      onClose={onClose}
    >
      {step === 'ask' ? (
        <>
          {payday.bonuses.length > 0 ? <Text style={note}>Includes {payday.bonuses.join(', ')}.</Text> : null}
          <AnswerRow
            items={[
              { icon: 'checkmark', label: 'Yes, all of it', onPress: () => setStep('acct') },
              { icon: 'document-text-outline', label: 'Edit payslip', onPress: onEdit },
              { icon: 'time-outline', label: 'Not yet', onPress: onClose },
            ]}
          />
        </>
      ) : (
        <>
          {first === 'acct' ? <Text style={note}>From your payslip.</Text> : null}
          {own.length > 0 ? <CardStack label="Went into" value={account} onChange={setAccount} accounts={own} /> : <Text style={note}>Add an account under Accounts first.</Text>}
          <Text style={note}>The account is remembered for the next payday.</Text>
          {problem ? <Text style={[note, { color: c.err }]}>{problem}</Text> : null}
          <Pressable onPress={() => void save()} disabled={busy} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent }}>
            <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>{busy ? 'Saving…' : 'Add the pay'}</Text>
          </Pressable>
        </>
      )}
    </AnswerShell>
  );
}

/** Choose which categories show under Planned vs spent; saved to your account, so the web shows the same. */
export function PanelSheet({ all, shown, onClose, onSaved }: { all: { id: string; name: string }[]; shown: string[] | null; onClose: () => void; onSaved: () => void }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(shown ?? all.map((x) => x.id)));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (picked.size === 0) return setProblem('Pick at least one.');
    setBusy(true);
    const r = await saveNowCategories(supabase, all.every((x) => picked.has(x.id)) ? null : [...picked]);
    setBusy(false);
    if ('error' in r) return setProblem(r.error);
    onSaved();
  };
  return (
    <Sheet title="Planned vs spent shows" onClose={onClose}>
      <Body>Tap to show or hide a category.</Body>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {all.map((x) => (
          <Chip key={x.id} label={x.name} on={picked.has(x.id)} onPress={() => setPicked((p) => { const n = new Set(p); if (n.has(x.id)) n.delete(x.id); else n.add(x.id); return n; })} />
        ))}
      </View>
      <SheetActions onClose={onClose} onSave={() => void save()} busy={busy} problem={problem} />
    </Sheet>
  );
}
