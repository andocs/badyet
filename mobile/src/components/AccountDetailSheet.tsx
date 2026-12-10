import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { creditOwed } from '@/lib/accounts/v13';
import type { Card as CreditCard } from '@/lib/cards/load';
import { money } from '@/lib/domain/money';
import { shortDate } from '@/lib/now/format';
import { manilaDate } from '@/lib/now/summary';
import { CardBilling } from '~/components/CardBilling';
import { useConfirm } from '~/components/Confirm';
import { PressScale } from '~/components/PressScale';
import { Field, Input } from '~/components/Sheet';
import { Amount } from '~/components/ui';
import type { AccountCard } from '~/lib/accounts';
import { archiveAccount, editAccount, reconcileAccount } from '~/lib/accountsWrite';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';

type Saved = (message: string) => void;

/** The bottom sheet shell of an account: avatar and name on the left, a small Reconcile icon and Close on the right. */
function Shell({ a, subtitle, onClose, onReconcile, onEditAccount, children, footer }: { a: AccountCard; subtitle: string; onClose: () => void; onReconcile: () => void; onEditAccount?: () => void; children: ReactNode; footer?: ReactNode }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: c.surface, borderColor: c.line, paddingBottom: insets.bottom + 16 }]}>
        <View style={[s.grab, { backgroundColor: c.line }]} />
        <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={s.head}>
            <View style={[s.round, { backgroundColor: a.color }]}>
              <Text style={{ color: '#fff', fontFamily: fonts.display, fontSize: 16 }}>{a.name[0]?.toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontFamily: fonts.display, fontSize: 18 }} numberOfLines={1}>{a.name}</Text>
              <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>{subtitle}</Text>
            </View>
            {onEditAccount ? (
              <PressScale onPress={onEditAccount} accessibilityRole="button" accessibilityLabel={`Edit ${a.name}`} innerStyle={[s.round, s.tiny, { backgroundColor: c.soft }]}>
                <Ionicons name="pencil-outline" size={20} color={c.ink} />
              </PressScale>
            ) : null}
            <PressScale onPress={onReconcile} accessibilityRole="button" accessibilityLabel={`Reconcile ${a.name}`} innerStyle={[s.round, s.tiny, { backgroundColor: c.soft }]}>
              <Ionicons name="git-compare-outline" size={20} color={c.ink} />
            </PressScale>
            <PressScale onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" innerStyle={[s.round, s.tiny, { backgroundColor: c.soft }]}>
              <Ionicons name="close" size={20} color={c.ink} />
            </PressScale>
          </View>
          {children}
        </ScrollView>
        {footer}
      </View>
    </Modal>
  );
}

/** A colour band with the balance, like the web's account dialog. */
function Band({ a }: { a: AccountCard }) {
  const c = useTheme();
  const owed = a.kind === 'credit';
  return (
    <LinearGradient colors={[c.heroA, c.heroB]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.band}>
      <Text style={{ color: '#B9C9DD', fontFamily: fonts.bodyBold, fontSize: 12 }}>{owed ? 'Owed now' : 'Balance'}</Text>
      <Amount value={owed ? creditOwed(a.balance) : a.balance} fit style={{ color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 38 }} />
      <Text style={{ color: '#D3EFE6', fontFamily: fonts.body, fontSize: 12 }}>{a.latest ? `Confirmed ${shortDate(manilaDate(a.latest.asOf))}` : 'No balance set yet'}</Text>
    </LinearGradient>
  );
}

/** Tap an account: change its name or balance, then Save (grows) or Archive (red tint). Reconcile is the icon in the header. */
export function AccountDetailSheet({ a, onClose, onReconcile, onEditAccount, onSaved }: { a: AccountCard; onClose: () => void; onReconcile: () => void; onEditAccount?: () => void; onSaved: Saved }) {
  const c = useTheme();
  const ask = useConfirm();
  const shown = a.kind === 'credit' ? creditOwed(a.balance) : a.balance;
  const start = (shown / 100).toFixed(2);
  const [name, setName] = useState(a.name);
  const [balance, setBalance] = useState(start);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const renamed = name.trim() !== a.name;
    const changed = balance.trim() !== start;
    if (!renamed && !changed) return onClose();
    setBusy(true);
    setProblem(null);
    try {
      if (renamed) {
        const r = await editAccount(supabase, { id: a.id, name, institution: a.institution ?? '', last4: a.last4 ?? '', color: a.color });
        if ('error' in r) return setProblem(r.error);
      }
      if (changed) {
        const r = await reconcileAccount(supabase, { accountId: a.id, balance });
        if ('error' in r) return setProblem(r.error);
      }
      onSaved(`${name.trim()} saved.`);
    } finally {
      setBusy(false);
    }
  };

  const archive = async () => {
    if (!(await ask({ title: `Archive ${a.name}?`, goes: 'It leaves your accounts and the pickers.', stays: 'Its transactions are kept.', confirmLabel: 'Archive', danger: true }))) return;
    setBusy(true);
    setProblem(null);
    const r = await archiveAccount(supabase, a.id);
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved(`${a.name} archived.`);
  };

  const failed = !!problem && !busy;
  return (
    <Shell
      a={a}
      subtitle={subtitleOf(a)}
      onClose={onClose}
      onReconcile={onReconcile}
      onEditAccount={onEditAccount}
      footer={
        <View style={{ gap: 10, paddingTop: 12 }}>
          {failed ? <Text style={{ color: c.err, fontFamily: fonts.body, fontSize: 14 }}>{problem}</Text> : null}
          <View style={s.actions}>
            <PressScale onPress={() => void save()} disabled={busy} accessibilityRole="button" style={{ flex: 1 }} innerStyle={[s.btn, { backgroundColor: c.accent, opacity: busy ? 0.8 : 1 }]}>
              <Text style={{ color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 }}>{busy ? 'Saving…' : failed ? 'Try again' : 'Save'}</Text>
            </PressScale>
            <PressScale onPress={() => void archive()} disabled={busy} accessibilityRole="button" innerStyle={[s.btn, { backgroundColor: c.errTint }]}>
              <Text style={{ color: c.err, fontFamily: fonts.bodyBold, fontSize: 15 }}>Archive</Text>
            </PressScale>
          </View>
        </View>
      }
    >
      <Band a={a} />
      {a.fund ? (
        <View style={[s.pill, { backgroundColor: c.tint }]}>
          <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 13 }}>Linked to {a.fund} fund</Text>
        </View>
      ) : null}
      <View style={{ gap: 16, paddingTop: 6 }}>
        <Field label="Name">
          <Input value={name} onChangeText={setName} maxLength={30} />
        </Field>
        <Field label={a.kind === 'credit' ? 'Amount you owe now (₱)' : 'Balance (₱)'}>
          <Input value={balance} onChangeText={setBalance} keyboardType="decimal-pad" />
        </Field>
      </View>
    </Shell>
  );
}

/** A credit card: what is owed, the statements, payments, then Card settings. */
export function CardAccountSheet({ a, card, onClose, onReconcile, onEditAccount, onEdit, onPay }: { a: AccountCard; card: CreditCard; onClose: () => void; onReconcile: () => void; onEditAccount?: () => void; onEdit: () => void; onPay: () => void }) {
  const c = useTheme();
  const days = [card.statementDay === null ? null : `stmt ${card.statementDay}`, card.dueDay === null ? null : `due ${card.dueDay}`].filter(Boolean).join(' · ');
  return (
    <Shell a={a} subtitle={days || 'Credit card'} onClose={onClose} onReconcile={onReconcile} onEditAccount={onEditAccount}>
      <View style={s.owedRow}>
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>Owed now</Text>
        <Amount value={money(card.owed)} style={{ fontFamily: fonts.display, fontSize: 22 }} />
      </View>
      <CardBilling key={card.id} card={card} onEdit={onEdit} onPay={onPay} />
    </Shell>
  );
}

function subtitleOf(a: AccountCard) {
  const label: Record<string, string> = { ewallet: 'E-wallet', debit: 'Debit', savings: 'Savings', credit: 'Credit', cash: 'Cash' };
  return `${label[a.kind] ?? a.kind}${a.last4 ? ` ·· ${a.last4}` : ''}`;
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, padding: 16, gap: 12 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  tiny: { width: 36, height: 36, borderRadius: 18 },
  band: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, gap: 2 },
  actions: { flexDirection: 'row', gap: 10 },
  btn: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  pill: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' },
  owedRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
