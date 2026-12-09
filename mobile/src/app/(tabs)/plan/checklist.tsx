import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { restOf, type ChecklistLineOut, type WalletOut } from '@/lib/bills/checklist';
import { loadChecklist, type ChecklistData } from '@/lib/bills/load';
import { cancelTransfer, markBillSent, sendLump, undoBillSent } from '@/lib/bills/send';
import { setLineWallet, setPayAccount } from '@/lib/bills/settings';
import { money, sum } from '@/lib/domain/money';
import type { PayCutoff } from '@/lib/engine/types';
import { useConfirm } from '~/components/Confirm';
import { Dropdown } from '~/components/Dropdown';
import { PressScale } from '~/components/PressScale';
import { Field, Sheet, SheetActions } from '~/components/Sheet';
import { Amount, Bar, Body, Card, Chip, Notice, Screen, Tick } from '~/components/ui';
import { useHide } from '~/lib/hide';
import { peso } from '~/lib/money';
import { supabase } from '~/lib/supabase';
import { fonts, useTheme } from '~/lib/theme';
import { useLoad } from '~/lib/useLoad';

type Ready = Extract<ChecklistData, { kind: 'ready' }>;
type Run = (fn: () => Promise<{ ok: true } | { error: string }>) => Promise<void>;
type Theme = ReturnType<typeof useTheme>;
const HOW: Record<string, string> = { covered: 'covered by a transfer', payroll: 'already in your payroll account', ticked: 'sent' };

/** The line a tap on its name opens: today that is the wallet it goes to. */
interface EditLine {
  id: string;
  name: string;
  amount: number;
  walletId: string | null;
}

/** The pay checklist: each wallet's lines with a tick, "Send all" for a wallet; transfers the app spots tick lines by themselves. */
export default function Checklist() {
  const c = useTheme();
  const { hide } = useHide();
  const [cutoff, setCutoff] = useState<PayCutoff | undefined>(undefined);
  const { data, error, refreshing, reload } = useLoad(() => loadChecklist(supabase, cutoff));
  // Another cutoff tab: load it (the loader above already reads the new choice).
  useEffect(() => {
    if (cutoff !== undefined) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cutoff]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<{ ok: true } | { error: string }>) {
    setBusy(true);
    setProblem(null);
    const r = await fn();
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else await reload();
  }

  return (
    <Screen title="Pay checklist" refreshing={refreshing} onRefresh={reload}>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {!data && !error ? <Notice>Loading…</Notice> : null}
      {data?.kind === 'setup' ? <Notice>No salary on file yet. Add your salary under Salary first.</Notice> : null}
      {data?.kind === 'ready' ? (
        <Body2 data={data} cutoff={cutoff ?? data.cutoff} setCutoff={setCutoff} busy={busy} run={run} hide={hide} c={c} />
      ) : null}
    </Screen>
  );
}

function LineSheet({ line, accounts, onClose, run }: { line: EditLine; accounts: { id: string; name: string }[]; onClose: () => void; run: Run }) {
  const c = useTheme();
  const [wallet, setWallet] = useState<string | null>(line.walletId);
  const save = async () => {
    if (wallet && wallet !== line.walletId) await run(() => setLineWallet(supabase, line.id, wallet));
    onClose();
  };
  return (
    <Sheet title={line.name} icon="create-outline" onClose={onClose}>
      <View style={s.between}>
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 13 }}>This cutoff</Text>
        <Amount value={money(line.amount)} />
      </View>
      <Field label="Wallet">
        <Dropdown showLabel={false} label="Wallet" value={wallet} placeholder="Pick a wallet" options={accounts.map((a) => ({ value: a.id, label: a.name }))} onChange={setWallet} />
      </Field>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>The wallet is remembered on the budget line.</Text>
      <SheetActions onSave={() => void save()} />
    </Sheet>
  );
}

function Body2({ data, cutoff, setCutoff, busy, run, hide, c }: { data: Ready; cutoff: PayCutoff; setCutoff: (c: PayCutoff) => void; busy: boolean; run: Run; hide: boolean; c: Theme }) {
  const { checklist, payrollId, accounts } = data;
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'Account';
  const pct = checklist.total > 0 ? checklist.sent / checklist.total : 0;
  const [editing, setEditing] = useState<EditLine | null>(null);

  const tick = (l: ChecklistLineOut) => {
    if (!payrollId) return Alert.alert('Pick the account your pay lands in first.');
    if (l.how === 'ticked' && l.txnId) return void run(() => undoBillSent(supabase, l.txnId!));
    if (!l.sent) void run(() => markBillSent(supabase, { lineId: l.id, from: payrollId, amount: (l.amount / 100).toFixed(2) }));
  };

  return (
    <>
      <View style={s.chips}>
        <Chip label="1st cutoff" on={cutoff === 'first'} onPress={() => setCutoff('first')} />
        <Chip label="2nd cutoff" on={cutoff === 'second'} onPress={() => setCutoff('second')} />
      </View>

      <Card>
        <Dropdown label="Send from" value={payrollId} placeholder="Pick an account" options={accounts.map((a) => ({ value: a.id, label: a.name }))} onChange={(id) => id && void run(() => setPayAccount(supabase, id))} />
        <View style={s.between}>
          <Body bold>
            {checklist.sentCount} of {checklist.lineCount} sent
          </Body>
          <Text style={{ color: c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>
            {peso(checklist.sent, hide)} of {peso(checklist.total, hide)}
          </Text>
        </View>
        <Bar fraction={pct} color={c.accent} />
      </Card>

      {checklist.wallets.length === 0 ? <Notice>No budget line has a wallet yet. Tap a line below and pick its wallet.</Notice> : null}
      {checklist.wallets.map((w) => (
        <Wallet key={w.walletId} w={w} name={name(w.walletId)} payrollId={payrollId} busy={busy} hide={hide} c={c} onTick={tick} onEdit={(l) => setEditing({ id: l.id, name: l.name, amount: l.amount, walletId: w.walletId })} run={run} />
      ))}

      {data.unassigned.length > 0 ? (
        <Card>
          <View style={s.between}>
            <Body bold>
              No wallet yet · {data.unassigned.length} {data.unassigned.length === 1 ? 'line' : 'lines'}
            </Body>
            <Amount value={sum(data.unassigned.map((l) => l.amount))} />
          </View>
          {data.unassigned.map((l) => (
            <PressScale key={l.id} onPress={() => setEditing({ id: l.id, name: l.name, amount: l.amount, walletId: null })} accessibilityRole="button" accessibilityLabel={`Edit ${l.name}`} innerStyle={[s.line, { borderTopColor: c.line }]}>
              <Text style={{ flex: 1, color: c.ink, fontFamily: fonts.bodyBold, fontSize: 15 }}>{l.name}</Text>
              <Amount value={money(l.amount)} />
            </PressScale>
          ))}
        </Card>
      ) : null}

      {editing ? <LineSheet key={editing.id} line={editing} accounts={accounts} onClose={() => setEditing(null)} run={run} /> : null}
    </>
  );
}

function Wallet({ w, name, payrollId, busy, hide, c, onTick, onEdit, run }: { w: WalletOut; name: string; payrollId: string | null; busy: boolean; hide: boolean; c: Theme; onTick: (l: ChecklistLineOut) => void; onEdit: (l: ChecklistLineOut) => void; run: Run }) {
  const ask = useConfirm();
  const isPayroll = w.walletId === payrollId;
  const rest = restOf(w);
  const sentCount = w.lines.filter((l) => l.sent).length;
  const pct = w.total > 0 ? w.sent / w.total : 0;
  return (
    <Card style={isPayroll ? { borderColor: c.accent } : undefined}>
      <View style={s.between}>
        <View style={[s.between, { flexShrink: 1, justifyContent: 'flex-start', gap: 8 }]}>
          <Text numberOfLines={1} style={{ flexShrink: 1, color: c.ink, fontFamily: fonts.display, fontSize: 18 }}>{name}</Text>
          {isPayroll ? (
            <Text style={{ color: c.accentText, backgroundColor: c.soft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden', fontFamily: fonts.bodyBold, fontSize: 11 }}>payroll account</Text>
          ) : null}
        </View>
        <Amount value={w.total} />
      </View>
      <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
        {sentCount} of {w.lines.length} sent
      </Text>
      <Bar fraction={pct} color={c.accent} />
      {w.lines.map((l) => {
        const locked = l.sent && l.how !== 'ticked';
        return (
          <View key={l.id} style={[s.line, { borderTopColor: c.line }]}>
            <PressScale
              onPress={() => onTick(l)}
              disabled={busy || locked}
              accessibilityRole="button"
              accessibilityLabel={l.sent ? `${l.name}: ${HOW[l.how ?? 'ticked']}${l.how === 'ticked' ? '. Tap to undo' : ''}` : `Mark ${l.name} sent`}
              innerStyle={{ padding: 4 }}
            >
              <Tick on={l.sent} size={28} />
            </PressScale>
            <PressScale onPress={() => onEdit(l)} accessibilityRole="button" accessibilityLabel={`Edit ${l.name}`} style={{ flex: 1 }} innerStyle={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: l.sent ? c.muted : c.ink, fontFamily: fonts.bodyBold, fontSize: 15, textDecorationLine: l.sent ? 'line-through' : 'none' }}>{l.name}</Text>
              {l.reimbursed || l.pending ? (
                <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>{[l.reimbursed ? 'reimbursed later' : null, l.pending ? 'confirm in Inbox' : null].filter(Boolean).join(' · ')}</Text>
              ) : null}
            </PressScale>
            <Amount value={l.amount} style={{ color: l.sent ? c.muted : c.ink }} />
          </View>
        );
      })}
      {w.unmatched > 0 ? (
        <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
          {peso(w.unmatched, hide)} reached {name} from your payroll account but does not add up to the next line, so no line is ticked for it.
        </Text>
      ) : null}
      {w.lumps.map((t) => (
        <View key={t.id} style={s.between}>
          <Text style={{ color: c.muted, fontFamily: fonts.body, fontSize: 12 }}>
            Transfer {peso(t.amount, hide)}
            {t.pending ? ' (waiting in Inbox)' : ''}
          </Text>
          <PressScale
            onPress={async () => {
              if (await ask({ title: 'Undo this transfer?', message: `The ${peso(t.amount, hide)} transfer is removed, and the balances go back.`, confirmLabel: 'Undo', cancelLabel: 'Keep', danger: true })) void run(() => cancelTransfer(supabase, t.id));
            }}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Undo this transfer"
            innerStyle={{ minHeight: 36, justifyContent: 'center' }}
          >
            <Text style={{ color: c.accentText, fontFamily: fonts.bodyBold, fontSize: 13 }}>Undo</Text>
          </PressScale>
        </View>
      ))}
      {!isPayroll && rest.amount > 0 ? (
        <PressScale
          onPress={() => payrollId && void run(() => sendLump(supabase, { from: payrollId, to: w.walletId, amount: rest.amount }))}
          disabled={busy || !payrollId}
          accessibilityRole="button"
          innerStyle={[s.btn, { backgroundColor: w.sent === 0 ? c.accent : c.soft, opacity: busy || !payrollId ? 0.6 : 1 }]}
        >
          <Text style={{ color: w.sent === 0 ? c.onAccent : c.ink, fontFamily: fonts.bodyBold, fontSize: 14 }}>
            {w.sent === 0 ? 'Send all' : 'Send the rest'} {peso(rest.amount, hide)}
          </Text>
        </PressScale>
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, borderTopWidth: 1 },
  btn: { minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
