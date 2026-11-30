import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GmailMessage } from '@/lib/capture/email';
import { fakeDb } from '@/lib/test/fake-db';

// The whole capture cycle as the phone runs it. Only what needs a real phone or a real server is stood in for.
const phone = vi.hoisted(() => ({
  queue: [] as Record<string, unknown>[],
  mail: [] as unknown[],
  token: 'tok' as string | null,
  outbox: [] as Record<string, unknown>[],
  server: {} as Record<string, Record<string, unknown>[]>,
  log: [] as { e: string; d?: Record<string, unknown> }[],
}));

vi.mock('expo-sqlite/localStorage/install', () => {
  const kept = new Map<string, string>();
  globalThis.localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), clear: () => kept.clear() } as Storage;
  return {};
});
vi.mock('@modules/notification-listener', () => ({ drainQueue: () => phone.queue.splice(0), isAccessGranted: () => true, setAllowedPackages: () => {} }));
vi.mock('expo-crypto', () => {
  let n = 0;
  return { CryptoDigestAlgorithm: { SHA256: 'sha' }, digestStringAsync: async (_a: string, t: string) => `h(${t})`, randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});
vi.mock('./capture', async () => {
  const { defaultConfig, SOURCES } = await import('@/lib/capture/sources');
  return { loadCapture: async () => ({ configs: SOURCES.map(defaultConfig), rules: [], patterns: [], dedupe: { windowMin: 30, matchSource: false }, gmailAlert: true, missing: false }) };
});
vi.mock('./gmail', () => ({
  GmailAuthError: class extends Error {},
  listMessageIds: async () => (phone.mail as GmailMessage[]).map((m) => m.id),
  getMessage: async (_t: string, id: string) => (phone.mail as GmailMessage[]).find((m) => m.id === id)!,
}));
vi.mock('./googleAuth', () => ({ gmailToken: async () => phone.token, dropGmailToken: async () => {} }));
vi.mock('./outboxStore', () => ({ outbox: { add: async (r: Record<string, unknown>) => void phone.outbox.push(r) } }));
vi.mock('./supabase', () => ({ supabase: { from: (t: string) => fakeDb(phone.server).from(t) } }));
vi.mock('./diagUpload', () => ({ uploadDiag: async () => {} }));
vi.mock('./diag', () => ({ diag: (e: string, d?: Record<string, unknown>) => void phone.log.push({ e, d }) }));
vi.mock('./heldSync', () => ({ syncHeld: async () => {} }));
vi.mock('./pairing', () => ({ pairRecent: async () => 0 }));
vi.mock('@/lib/refunds/write', () => ({ fileRefunds: async () => 0 }));
vi.mock('@/lib/capture/transfer-category', () => ({ ensureTransferCategory: async () => 'transfer-category' }));

const send = async () => {
  phone.server.transactions!.push(...phone.outbox.splice(0));
};
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rows = (pairs: [string, string][]) => pairs.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
// After the last item the server had saved when the repair below was written.
const AFTER = Date.parse('2026-11-30T05:00:00Z');
const bpiEmail = (id: string, ref: string, amount: string, at = String(AFTER)): GmailMessage => ({
  id,
  internalDate: at,
  payload: {
    mimeType: 'text/html',
    headers: [{ name: 'Authentication-Results', value: 'mx.google.com; dmarc=pass header.from=bpi.com.ph' }, { name: 'From', value: 'bpiinstapay@bpi.com.ph' }, { name: 'Subject', value: 'Incoming Interbank Funds Transfer Confirmation' }],
    body: { data: b64(`<table>${rows([['Reference Number', ref], ['Transfer To', 'XXXXXXXXXX2222'], ['Bank Name', 'Sample Bank'], ['Transfer Amount', `PHP ${amount}`]])}</table>`) },
  },
});
const PAID = 'You have paid P112.00 of GCash to purchase SAMPLE STORE with a convenience fee of P3.00 for 0969 on 09-23-26 08:55 AM. Ref. No. 100000001.';
const gcashAlert = (postTime = Date.parse('2026-11-21T03:55:00Z'), text = PAID) => ({ package: 'com.globe.gcash.android', title: 'Your Buy Load Transaction Update', text, bigText: null, postTime });

async function engine() {
  vi.resetModules();
  return import('./captureEngine');
}

beforeEach(() => {
  phone.queue.length = 0;
  phone.mail = [];
  phone.token = 'tok';
  phone.outbox.length = 0;
  phone.log.length = 0;
  phone.server = { transactions: [], accounts: [{ id: 'a-gcash', name: 'GCash', institution: null, last4: null }, { id: 'a-bpi', name: 'BPI', institution: null, last4: '2222' }] };
  globalThis.localStorage?.clear();
});

describe('a whole capture cycle', () => {
  it('turns a waiting notification into an Inbox item', async () => {
    const { requestCapture } = await engine();
    phone.queue.push(gcashAlert());
    await requestCapture({ forceGmail: true, source: 'notification', send });
    expect(phone.server.transactions).toMatchObject([{ account_id: 'a-gcash', source: 'notification' }]);
  });

  it('turns new emails into Inbox items', async () => {
    const { requestCapture } = await engine();
    phone.mail = [bpiEmail('m1', 'REF-1', '50.00'), bpiEmail('m2', 'REF-2', '75.00', String(AFTER + 3_600_000))];
    await requestCapture({ forceGmail: true, source: 'app', send });
    expect(phone.server.transactions!.map((t) => [t.account_id, t.amount, t.source])).toEqual([['a-bpi', 5_000, 'import'], ['a-bpi', 7_500, 'import']]);
    expect(phone.log.find((l) => l.e === 'gmail-done')!.d).toMatchObject({ status: 'ok', checked: 2, found: 2 });
  });

  it('keeps two real emails for the same amount a minute apart', async () => {
    const { requestCapture } = await engine();
    phone.mail = [bpiEmail('m1', 'REF-1', '50.00'), bpiEmail('m2', 'REF-2', '50.00', String(AFTER + 60_000))];
    await requestCapture({ forceGmail: true, source: 'app', send });
    expect(phone.server.transactions).toHaveLength(2);
  });

  it('reads a notification and an email that arrive together, then keeps working for the next ones', async () => {
    const { requestCapture } = await engine();
    phone.mail = [bpiEmail('m1', 'REF-1', '50.00')];
    phone.queue.push(gcashAlert());
    await requestCapture({ forceGmail: true, source: 'notification', send });
    expect(phone.server.transactions).toHaveLength(2);

    phone.mail = [...phone.mail, bpiEmail('m3', 'REF-3', '90.00', String(AFTER + 7_200_000))];
    phone.queue.push(gcashAlert(Date.parse('2026-11-21T09:00:00Z'), PAID.replace('100000001', '100000002').replace('P112.00', 'P212.00')));
    await requestCapture({ forceGmail: true, source: 'notification', send });
    expect(phone.server.transactions).toHaveLength(4);
  });

  it('reads emails marked as read again, once, and only those newer than the last one saved', async () => {
    localStorage.setItem('gmail_seen', JSON.stringify(['old', 'missed']));
    phone.mail = [bpiEmail('old', 'REF-OLD', '10.00', String(Date.parse('2026-11-30T02:00:00Z'))), bpiEmail('missed', 'REF-MISSED', '20.00', String(AFTER))];
    const first = await engine();
    await first.requestCapture({ forceGmail: true, source: 'app', send });
    expect(phone.server.transactions!.map((t) => t.amount)).toEqual([2_000]);

    // Next start of the app: nothing is read a second time.
    const second = await engine();
    await second.requestCapture({ forceGmail: true, source: 'app', send });
    expect(phone.server.transactions).toHaveLength(1);
    expect(phone.log.filter((l) => l.e === 'gmail-list').at(-1)!.d).toEqual({ matched: 2, alreadyRead: 2 });
  });

  it('says in the log when Gmail needs you to sign in again', async () => {
    const { requestCapture } = await engine();
    phone.token = null;
    await requestCapture({ forceGmail: true, source: 'app', send });
    expect(phone.log.find((l) => l.e === 'gmail-done')!.d).toEqual(expect.objectContaining({ status: 'not-connected' }));
  });
});
