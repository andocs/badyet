import { drainQueue, isAccessGranted } from '@modules/notification-listener';
import * as Crypto from 'expo-crypto';
import 'expo-sqlite/localStorage/install';
import { useSyncExternalStore } from 'react';
import { confirmedRow, counterLeg } from '@/lib/capture/held';
import type { Recent } from '@/lib/capture/recent';
import { buildRow, type AccountLite, type TxnInsert } from '@/lib/capture/row';
import { ensureTransferCategory } from '@/lib/capture/transfer-category';
import { applyAllowlist } from './allowlist';
import { loadCapture } from './capture';
import { runCapture, type Held, type RunContext, type RunDeps } from './captureRun';
import { getMessage, GmailAuthError, listMessageIds } from './gmail';
import { dropGmailToken, gmailToken } from './googleAuth';
import { runGmail, type GmailResult } from './gmailRun';
import { outbox } from './outboxStore';
import { describeMail } from './mailLog';
import { mailReport } from './mailReport';
import { diag } from './diag';
import { uploadDiag } from './diagUpload';
import { withLimit } from './http';
import { syncHeld } from './heldSync';
import { pairRecent } from './pairing';
import { fileRefunds } from '@/lib/refunds/write';
import type { MadeLeg } from '@/lib/capture/claim';
import { PAIR_WINDOW_MS } from '@/lib/capture/pair';
import { supabase } from './supabase';

// Everything capture does that is not a screen, so the app, the 15 minute background task and the headless notification task share it.

const CTX_KEY = 'capture_ctx';
const HELD_KEY = 'capture_held';
const HELD_SYNCED_KEY = 'capture_held_synced';
const SEEN_KEY = 'gmail_seen';
const RECENT_KEY = 'capture_recent';
const GMAIL_LAST_KEY = 'gmail_last';
const GMAIL_ON_KEY = 'gmail_on';
const RECONNECT_KEY = 'gmail_reconnect';
const LAST_RUN_KEY = 'capture_last_run';
const GMAIL_EVERY_MS = 5 * 60_000;

/**
 * One-time repair for 30 Nov 2026: nothing captured after the last item the server saved (10:44 Manila time) came through, so the
 * emails of the last 3 days are looked at again. Only ones newer than that are read, so nothing already saved is added twice.
 */
const REREAD_KEY = 'gmail_reread_20261130_b';
const LAST_SAVED_AT = Date.parse('2026-11-30T02:44:36Z');
const skipSaved = <M extends { internalDate?: string }>(m: M): M => (Number(m.internalDate) > 0 && Number(m.internalDate) <= LAST_SAVED_AT ? { ...m, payload: undefined } : m);

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};

if (!read<boolean>(REREAD_KEY, false)) {
  write(SEEN_KEY, []);
  // What was seen lately goes too, or an email could be taken for a repeat of something that was never saved.
  write(RECENT_KEY, []);
  write(GMAIL_LAST_KEY, 0);
  write(REREAD_KEY, true);
}

export type RunSource = 'app' | 'notification' | 'background';
export interface LastRun {
  at: number;
  source: RunSource;
  added: number;
}
export const readLastRun = (): LastRun | null => read<LastRun | null>(LAST_RUN_KEY, null);

// A tiny shared store so screens can show what capture is doing.
export interface CaptureStatus {
  /** Captures waiting for an account. */
  held: number;
  /** The same captures, so the Inbox can ask about each one. */
  heldItems: Held[];
  /** The last Gmail check. */
  gmail: (GmailResult & { at: number }) | { status: 'error'; message: string; at: number } | null;
  /** Gmail was connected but Google wants you to sign in again (the weekly re-sign-in). */
  reconnect: boolean;
}
let status: CaptureStatus = { held: read<Held[]>(HELD_KEY, []).length, heldItems: read<Held[]>(HELD_KEY, []), gmail: null, reconnect: read<boolean>(RECONNECT_KEY, false) };
const listeners = new Set<() => void>();
const setStatus = (patch: Partial<CaptureStatus>) => {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
export const useCaptureStatus = () => useSyncExternalStore(subscribe, () => status);
export const useHeldCount = () => useSyncExternalStore(subscribe, () => status.held);
export const useHeldItems = () => useSyncExternalStore(subscribe, () => status.heldItems);
export const useGmailReconnect = () => useSyncExternalStore(subscribe, () => status.reconnect);

/** Called when Gmail is connected or disconnected, so a later expiry can be told from "never connected". */
export function setGmailConnected(on: boolean) {
  write(GMAIL_ON_KEY, on);
  if (!on) {
    write(RECONNECT_KEY, false);
    setStatus({ reconnect: false });
  }
}

function setReconnect(on: boolean) {
  if (status.reconnect === on) return;
  write(RECONNECT_KEY, on);
  setStatus({ reconnect: on });
}

/** Your capture settings and accounts; remembered so a capture still works with no signal. */
async function loadContext(): Promise<RunContext | null> {
  try {
    const [cap, acc] = await Promise.all([loadCapture(supabase), supabase.from('accounts').select('id, name, institution, last4').is('archived_at', null)]);
    if (acc.error) throw acc.error;
    const ctx: RunContext = { configs: cap.configs, rules: cap.rules, patterns: cap.patterns, dedupe: cap.dedupe, accounts: (acc.data ?? []) as AccountLite[] };
    write(CTX_KEY, ctx);
    applyAllowlist(ctx.configs, cap.gmailAlert, ctx.rules);
    return ctx;
  } catch {
    return read<RunContext | null>(CTX_KEY, null);
  }
}

const hash = (text: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);

/** Other sides the app made itself (no message yet) on this account for this money, within an hour either way. */
async function madeLegs(row: TxnInsert): Promise<MadeLeg[]> {
  const at = Date.parse(row.occurred_at);
  const { data } = await supabase
    .from('transactions')
    .select('id, account_id, amount, occurred_at, transfer_peer_id')
    .eq('account_id', row.account_id)
    .eq('amount', row.amount)
    .eq('kind', 'transfer')
    .in('source', ['notification', 'import'])
    .is('dedupe_hash', null)
    .not('transfer_peer_id', 'is', null)
    .neq('status', 'ignored')
    .gte('occurred_at', new Date(at - PAIR_WINDOW_MS).toISOString())
    .lte('occurred_at', new Date(at + PAIR_WINDOW_MS).toISOString());
  const legs = (data ?? []) as { id: string; account_id: string; amount: number; occurred_at: string; transfer_peer_id: string }[];
  if (legs.length === 0) return [];
  const peers = await supabase.from('transactions').select('id, account_id').in('id', legs.map((l) => l.transfer_peer_id));
  const accountOf = new Map(((peers.data ?? []) as { id: string; account_id: string }[]).map((p) => [p.id, p.account_id]));
  return legs.map((l) => ({ id: l.id, accountId: l.account_id, amount: l.amount, at: Date.parse(l.occurred_at), peerAccountId: accountOf.get(l.transfer_peer_id) ?? '' }));
}

async function claimLeg(id: string, key: string): Promise<void> {
  await supabase.from('transactions').update({ dedupe_hash: key }).eq('id', id).is('dedupe_hash', null);
}

/** The same money movement already recorded within 3 minutes in the same account (the phone alert usually comes first). */
async function isDuplicate(row: TxnInsert): Promise<boolean> {
  const at = Date.parse(row.occurred_at);
  const { data } = await supabase
    .from('transactions')
    .select('id')
    .eq('account_id', row.account_id)
    .eq('amount', row.amount)
    .gte('occurred_at', new Date(at - 180_000).toISOString())
    .lte('occurred_at', new Date(at + 180_000).toISOString())
    .limit(1);
  return (data?.length ?? 0) > 0;
}

/**
 * You answered the Inbox's question about a capture that no account claimed: which of your accounts it belongs to and, if the other
 * side is also yours, which one. It joins the Inbox as a pending row (naming the other account when there is one, so the pairing can
 * make it a transfer) and stops being held. Drop it with `accountId: null`.
 */
export async function resolveHeld(args: {
  hash: string;
  accountId: string | null;
  other?: { id: string; name: string } | null;
  categoryId?: string | null;
  send?: () => Promise<void> | void;
}): Promise<void> {
  const all = read<Held[]>(HELD_KEY, []);
  const h = all.find((x) => x.hash === args.hash);
  if (!h) return;
  if (args.accountId) {
    const parsed = args.other ? { ...h.parsed, counterparty: args.other.name } : h.parsed;
    const decision = { ...h.decision, status: 'pending' as const, accountId: args.accountId };
    const base = buildRow({ id: Crypto.randomUUID(), parsed, decision, accountId: args.accountId, postTime: h.postTime, hash: h.hash, source: h.origin });
    // Answered here, so it is confirmed at once: a transfer when the other side is also yours, otherwise under the chosen category.
    const transfer = !!args.other;
    if (!transfer && !args.categoryId) return;
    if (args.other && args.other.id === args.accountId) return;
    const transferCategoryId = transfer ? await ensureTransferCategory(supabase).catch(() => null) : null;
    const row = confirmedRow(base, { transfer, categoryId: args.categoryId ?? null, transferCategoryId, at: new Date().toISOString() });
    await outbox.add(row);
    // The other account gets its half too (sent after the first, in order), so a card payment lowers what the card owes.
    if (args.other) await outbox.add(counterLeg(row, args.other.id, Crypto.randomUUID()));
  }
  const rest = all.filter((x) => x.hash !== args.hash);
  write(HELD_KEY, rest);
  setStatus({ held: rest.length, heldItems: rest });
  // Answered here: it is no longer waiting on the web either.
  try {
    await supabase.from('held_captures').delete().eq('hash', args.hash);
  } catch {}
  if (args.accountId) {
    await args.send?.();
    await pairRecent(supabase);
    await fileRefunds(supabase).catch(() => 0);
  }
}

const captureDeps: RunDeps = {
  loadContext,
  drain: () => {
    const queued = drainQueue();
    // How many alerts were waiting, never what they said.
    if (queued.length > 0) diag('queue', { n: queued.length, gmailApp: queued.filter((q) => q.package === 'com.google.android.gm').length });
    return queued;
  },
  readHeld: () => read<Held[]>(HELD_KEY, []),
  writeHeld: (h) => write(HELD_KEY, h),
  enqueue: (row) => outbox.add(row),
  hash,
  newId: () => Crypto.randomUUID(),
  transferCategoryId: () => ensureTransferCategory(supabase).catch(() => null),
  isDuplicate,
  madeLegs,
  claimLeg,
  readRecent: () => read<Recent[]>(RECENT_KEY, []),
  writeRecent: (r) => write(RECENT_KEY, r),
};

/** Remembers which addresses sent mail, for the Rules page's sender picker (address and count only). Never fails a capture run. */
async function noteSenders(counts: Record<string, number>): Promise<void> {
  try {
    const addresses = Object.keys(counts).slice(0, 50);
    if (addresses.length === 0) return;
    const { data } = await supabase.from('seen_senders').select('address, emails').in('address', addresses);
    const before = new Map(((data ?? []) as { address: string; emails: number }[]).map((r) => [r.address, r.emails]));
    const now = new Date().toISOString();
    await supabase.from('seen_senders').upsert(
      addresses.filter((a) => a.length >= 3 && a.length <= 200).map((address) => ({ address, emails: (before.get(address) ?? 0) + (counts[address] ?? 0), updated_at: now })),
      { onConflict: 'user_id,address' },
    );
  } catch {}
}

/** What would happen to each recent email, for you to read on the phone. Changes nothing. */
export const checkMyEmails = () =>
  mailReport({
    loadContext,
    token: gmailToken,
    list: (t, q) => listMessageIds(t, q),
    get: (t, id) => getMessage(t, id),
    hash,
    saved: async (h) => {
      const r = await supabase.from('transactions').select('status').eq('dedupe_hash', h).limit(1);
      if (r.error) throw r.error;
      return (r.data?.[0] as { status: string } | undefined)?.status ?? null;
    },
    read: () => read<string[]>(SEEN_KEY, []),
  });

async function checkGmail(): Promise<void> {
  try {
    const r = await runGmail({
      loadContext,
      token: gmailToken,
      list: async (t, q) => {
        const ids = await listMessageIds(t, q);
        const read1 = new Set(read<string[]>(SEEN_KEY, []));
        diag('gmail-list', { matched: ids.length, alreadyRead: ids.filter((id) => read1.has(id)).length });
        return ids;
      },
      get: async (t, id) => {
        const m = await getMessage(t, id);
        const kept = skipSaved(m);
        try {
          diag('gmail-mail', describeMail(m, read<RunContext | null>(CTX_KEY, null), kept !== m));
        } catch {
          // The log line is never worth losing an email over.
        }
        return kept;
      },
      readSeen: () => read<string[]>(SEEN_KEY, []),
      writeSeen: (ids) => write(SEEN_KEY, ids),
      readHeld: captureDeps.readHeld,
      writeHeld: captureDeps.writeHeld,
      hash,
      readRecent: captureDeps.readRecent,
      writeRecent: captureDeps.writeRecent,
      noteSenders: (counts) => void noteSenders(counts),
    });
    // "Not connected" after it was connected means the weekly sign-in ran out.
    if (r.status === 'ok') {
      write(GMAIL_ON_KEY, true);
      setReconnect(false);
    } else if (r.status === 'not-connected' && read<boolean>(GMAIL_ON_KEY, false)) {
      setReconnect(true);
    }
    setStatus({ gmail: { ...r, at: Date.now() } });
  } catch (e) {
    if (e instanceof GmailAuthError) {
      const t = await gmailToken();
      if (t) await dropGmailToken(t);
      if (read<boolean>(GMAIL_ON_KEY, false)) setReconnect(true);
    }
    setStatus({ gmail: { status: 'error', message: e instanceof Error ? e.message : 'Could not check Gmail.', at: Date.now() } });
  }
}

/** Whether Android lets the app read notifications, for the log. */
function notificationAccess(): string {
  try {
    return isAccessGranted() ? 'on' : 'off';
  } catch {
    return 'unknown';
  }
}

/** What the last Gmail check came to, for the log: counts and the reason it stopped, never anything from an email. */
function gmailOutcome(g: CaptureStatus['gmail']): Record<string, string | number | boolean> {
  if (!g) return { status: 'none' };
  if (g.status === 'ok') return { status: g.status, checked: g.checked, found: g.found, ignored: g.ignored, skipped: g.skipped, unverified: g.unverified ?? 0 };
  return g.status === 'error' ? { status: g.status, why: g.message.slice(0, 80) } : { status: g.status };
}

let running = false;
let runningSince = 0;
/** A cycle that has not finished in this long is stuck on something that never answered; the next call may start fresh. */
const STUCK_CYCLE_MS = 3 * 60_000;
let again = false;
let againForce = false;

/**
 * One capture cycle: Gmail (when due or forced), then the listener queue, then sending and pairing.
 * Safe to call from anywhere at any time: if a cycle is already running it asks for one more pass and returns.
 */
export async function requestCapture(opts: { forceGmail: boolean; source: RunSource; send: () => Promise<void> }): Promise<void> {
  if (running && Date.now() - runningSince > STUCK_CYCLE_MS) running = false;
  if (running) {
    again = true;
    againForce = againForce || opts.forceGmail;
    return;
  }
  running = true;
  runningSince = Date.now();
  diag('capture-start', { src: opts.source, access: notificationAccess() });
  let added = 0;
  // What the last pass did with what it read, so the log can tell a held capture from an ignored or skipped one.
  let last: { held: number; skipped: number; ignored: number } | null = null;
  try {
    let force = opts.forceGmail;
    do {
      again = false;
      if (force || Date.now() - read<number>(GMAIL_LAST_KEY, 0) > GMAIL_EVERY_MS) {
        write(GMAIL_LAST_KEY, Date.now());
        const gAt = Date.now();
        await withLimit(checkGmail(), 45_000, 'gmail');
        const g = status.gmail;
        diag('gmail-done', { ms: Date.now() - gAt, ...gmailOutcome(g) });
      }
      const s = (await withLimit(runCapture(captureDeps), 60_000, 'run-capture')) ?? { added: 0, held: read<Held[]>(HELD_KEY, []).length, skipped: 0, ignored: 0 };
      // The web shows held captures too, so keep the table and this list in line (answered on the web leaves here; new ones go up).
      try {
        await syncHeld(supabase, { read: () => read<Held[]>(HELD_KEY, []), write: (h) => write(HELD_KEY, h), readSynced: () => read<string[]>(HELD_SYNCED_KEY, []), writeSynced: (x) => write(HELD_SYNCED_KEY, x) });
      } catch {}
      const heldNow = read<Held[]>(HELD_KEY, []);
      setStatus({ held: heldNow.length, heldItems: heldNow });
      added += s.added;
      last = { held: s.held, skipped: s.skipped, ignored: s.ignored };
      if (s.added > 0) {
        await withLimit(opts.send(), 30_000, 'send');
        await withLimit(pairRecent(supabase), 30_000, 'pair');
        // After pairing, so money that is the other side of your own move is never taken for a refund.
        await withLimit(fileRefunds(supabase), 30_000, 'refunds');
      }
      force = againForce;
      againForce = false;
    } while (again);
    write(LAST_RUN_KEY, { at: Date.now(), source: opts.source, added } satisfies LastRun);
  } catch {
    // Anything unexpected: the queue and held items are untouched, so the next trigger retries.
  } finally {
    diag('capture-end', { src: opts.source, ms: Date.now() - runningSince, added, ...(last ?? {}) });
    running = false;
    void uploadDiag(supabase);
  }
}
