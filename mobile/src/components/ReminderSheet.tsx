import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { money, type Money } from '@/lib/domain/money';
import { dueBadge, paybackAmount, paybackEffect, paybackInput, pesoText, promptDetail, receivedOptions, writeOffEffect } from '@/lib/lending/forms';
import { dueChips, outstandingOf, type Loan } from '@/lib/lending/model';
import { postponeLoan, recordPayback, writeOffLoan, type Result } from '@/lib/lending/write';
import { CardStack, type StackAccount } from '~/components/CardStack';
import { Choices, DateField, Effect, lendingEnv, Muted, type PaybackContext } from '~/components/Lending';
import { Field, Input, SheetActions } from '~/components/Sheet';
import { PressScale } from '~/components/PressScale';
import { Amount } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { useReduceMotion } from '~/lib/motion';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

type Icon = keyof typeof Ionicons.glyphMap;

/** The web's answer sheet: header, two-step progress, the amount band, a question, then the answer or the step. */
export function AnswerShell({ icon, title, sub, first, label, amount, question, onBack, onClose, children }: { icon: Icon; title: string; sub: string; first: boolean; label: string; amount: Money; question: string; onBack: () => void; onClose: () => void; children: ReactNode }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType={reduce ? 'none' : 'slide'} transparent onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: c.surface, borderColor: c.line, paddingBottom: insets.bottom + 16 }]}>
        <View style={[s.grab, { backgroundColor: c.line }]} />
        <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={s.head}>
            {first ? (
              <View style={[s.round, { backgroundColor: c.tint }]}>
                <Ionicons name={icon} size={20} color={c.accentText} />
              </View>
            ) : (
              <PressScale onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" innerStyle={[s.round, { backgroundColor: c.soft }]}>
                <Ionicons name="arrow-back" size={20} color={c.ink} />
              </PressScale>
            )}
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{title}</Text>
              <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{sub}</Text>
            </View>
            <PressScale onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" innerStyle={[s.round, { backgroundColor: c.soft }]}>
              <Ionicons name="close" size={20} color={c.ink} />
            </PressScale>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }} accessible accessibilityLabel={first ? 'Step 1 of 2' : 'Step 2 of 2'}>
            <View style={[s.seg, { backgroundColor: c.accent }]} />
            <View style={[s.seg, { backgroundColor: first ? c.soft : c.accent }]} />
          </View>
          <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.band}>
            <Text style={{ color: '#bfe9dc', fontFamily: fonts.bodyBold, fontSize: 12 }}>{label}</Text>
            <Amount value={amount} style={{ color: '#fff', fontFamily: fonts.display, fontSize: 34, lineHeight: 40 }} fit />
          </LinearGradient>
          <Text style={{ color: c.muted, fontFamily: fonts.bodyBold, fontSize: 13, textAlign: 'center' }}>{question}</Text>
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** One row of round answers; the first is filled with the accent. */
export function AnswerRow({ items }: { items: { icon: Icon; label: string; onPress: () => void }[] }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
      {items.map((x, i) => (
        <PressScale key={x.label} onPress={x.onPress} accessibilityRole="button" accessibilityLabel={x.label} innerStyle={{ alignItems: 'center', gap: 8, width: 76 }}>
          <View style={[s.answer, { backgroundColor: i === 0 ? c.accent : c.soft }]}>
            <Ionicons name={x.icon} size={22} color={i === 0 ? c.onAccent : c.ink} />
          </View>
          <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 12, textAlign: 'center' }}>{x.label}</Text>
        </PressScale>
      ))}
    </View>
  );
}

type Step = 'ask' | 'acct' | 'part' | 'date' | 'cat';

/** A loan that is due: Paid in full, Part of it, Later (a new date) or Write off. Saves through the same lending calls the Now card used. */
export function LoanReminderSheet({ loan, ctx, stack, onClose, onDone }: { loan: Loan; ctx: PaybackContext; stack: StackAccount[]; onClose: () => void; onDone: () => void }) {
  const c = useTheme();
  const { hide } = useHide();
  const owed = outstandingOf(loan);
  const next = dueChips(ctx.today, ctx.paydays).find((d) => d.date > ctx.today)!.date;
  const [step, setStep] = useState<Step>('ask');
  const [received, setReceived] = useState(ctx.accounts[0] ? `acct:${ctx.accounts[0].id}` : 'cash');
  const [amount, setAmount] = useState('');
  const [nextDue, setNextDue] = useState<string>(next);
  const [note, setNote] = useState('');
  const [category, setCategory] = useState('');
  const [noteOn, setNoteOn] = useState(ctx.accounts[0]?.id ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mask = (t: string) => (hide ? t.replace(/₱[\d,.]*\d/g, '₱•••') : t);
  const whole = step === 'acct';
  // Money already in the Inbox is offered first, so it is not counted twice.
  const inbox = step === 'acct' || step === 'part' ? receivedOptions(ctx.choices, [], owed, whole, ctx.today).filter((o) => o.key.startsWith('txn:')) : [];
  const part = step === 'part' ? paybackAmount(ctx.choices, received, amount) : null;
  const go = (to: Step) => {
    setStep(to);
    setProblem(null);
  };
  const run = async (save: () => Promise<Result>) => {
    setBusy(true);
    setProblem(null);
    const r = await save();
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onDone();
  };
  const savePayback = () => void run(() => recordPayback(supabase, paybackInput(loan.id, received, whole ? (owed / 100).toFixed(2) : amount, step === 'part' && part !== null && part < owed ? nextDue : null), lendingEnv()));

  const picker = (label: string) => (
    <View style={{ gap: 10 }}>
      <CardStack
        label={label}
        accounts={stack}
        noneLabel="Cash no account tracks"
        value={received.startsWith('acct:') ? received.slice(5) : received === 'cash' ? '' : null}
        onChange={(id) => setReceived(id === '' ? 'cash' : `acct:${id}`)}
      />
      {inbox.length > 0 ? <Choices label="Or already in the Inbox" options={inbox} value={received} onPick={setReceived} /> : null}
    </View>
  );

  const questions: Record<Step, string> = { ask: 'How did it go?', acct: 'Where did it arrive?', part: 'How much, and which account?', date: `When will ${loan.borrower} pay you now?`, cat: 'Count it as spending in' };
  const actions = (label: string, onSave: () => void) => <SheetActions onSave={onSave} busy={busy} saveLabel={label} problem={problem} />;

  return (
    <AnswerShell icon="return-up-back-outline" title={`${loan.borrower}'s payback`} sub={dueBadge(loan, ctx.today).text} first={step === 'ask'} label="to receive" amount={money(owed)} question={questions[step]} onBack={() => go('ask')} onClose={onClose}>
      {step === 'ask' ? (
        <>
          <AnswerRow
            items={[
              { icon: 'checkmark', label: 'Paid in full', onPress: () => go('acct') },
              { icon: 'contrast-outline', label: 'Part of it', onPress: () => go('part') },
              { icon: 'time-outline', label: 'Later', onPress: () => go('date') },
              { icon: 'close', label: 'Write off', onPress: () => go('cat') },
            ]}
          />
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12, textAlign: 'center' }}>{mask(promptDetail(loan))}</Text>
        </>
      ) : null}
      {step === 'acct' ? (
        <>
          {picker('Where did it arrive?')}
          <Effect>{mask(paybackEffect(loan.from, owed, owed, loan.borrower, null))}</Effect>
          {actions('Save as paid', savePayback)}
        </>
      ) : null}
      {step === 'part' ? (
        <>
          {received.startsWith('txn:') ? null : (
            <Field label="Amount received (₱)">
              <Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Amount received" />
            </Field>
          )}
          {picker('Where did it arrive?')}
          <DateField label={part !== null && part < owed ? `When will the other ${mask(pesoText(owed - part))} come?` : 'When will the rest come?'} value={nextDue} onChange={setNextDue} ctx={ctx} />
          {part !== null && part <= owed ? <Effect>{mask(paybackEffect(loan.from, part, owed, loan.borrower, /^\d{4}-\d{2}-\d{2}$/.test(nextDue) ? nextDue : null))}</Effect> : null}
          {actions('Save', savePayback)}
        </>
      ) : null}
      {step === 'date' ? (
        <>
          <DateField label="New expected date" value={nextDue} onChange={setNextDue} ctx={ctx} weeks={1} />
          <Field label="Note (optional)">
            <Input value={note} onChangeText={setNote} maxLength={200} accessibilityLabel="Note" />
          </Field>
          <Muted>A date is required. The reminder comes back on that day.</Muted>
          {actions('Postpone', () => void run(() => postponeLoan(supabase, { loanId: loan.id, newDue: nextDue, note }, lendingEnv())))}
        </>
      ) : null}
      {step === 'cat' ? (
        <>
          <Choices label="Category" options={ctx.categories.map((x) => ({ key: x.id, label: x.name }))} value={category} onPick={setCategory} />
          {loan.accountId ? null : <Choices label="Note it on (that balance does not change)" options={ctx.accounts.map((x) => ({ key: x.id, label: x.name }))} value={noteOn} onPick={setNoteOn} />}
          <Effect>{mask(writeOffEffect(loan.from, owed, loan.borrower, ctx.categories.find((x) => x.id === category)?.name ?? null))}</Effect>
          {actions(`Write off ${mask(pesoText(owed))}`, () => (category === '' ? setProblem('Pick the category it counts against.') : void run(() => writeOffLoan(supabase, { loanId: loan.id, categoryId: category, accountId: loan.accountId ? null : noteOn }, lendingEnv()))))}
        </>
      ) : null}
    </AnswerShell>
  );
}

/**
 * A card bill. Paying goes to the card's own pay screen (what the bell did before); Not yet puts the reminder off until tomorrow.
 */
export function CardReminderSheet({ title, sub, remaining, onPay, onSeeCard, onLater, onClose }: { title: string; sub: string; remaining: Money; onPay: () => void; onSeeCard: () => void; onLater: () => void; onClose: () => void }) {
  const c = useTheme();
  return (
    <AnswerShell icon="card-outline" title={title} sub={sub} first label="to pay" amount={remaining} question="Have you paid it?" onBack={onClose} onClose={onClose}>
      <AnswerRow
        items={[
          { icon: 'checkmark', label: 'Paid in full', onPress: onPay },
          { icon: 'contrast-outline', label: 'Part of it', onPress: onPay },
          { icon: 'time-outline', label: 'Not yet', onPress: onLater },
        ]}
      />
      <Pressable onPress={onSeeCard} accessibilityRole="link" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 14 }}>See the card ›</Text>
      </Pressable>
    </AnswerShell>
  );
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, padding: 16, gap: 12 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  seg: { flex: 1, height: 4, borderRadius: 2 },
  band: { borderRadius: 14, padding: 16, gap: 2 },
  answer: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
});
