import { describe, expect, it } from 'vitest';
import { decide } from '@/lib/capture/decide';
import { placeCapture } from '@/lib/capture/place';
import { buildRow } from '@/lib/capture/row';
import { defaultConfig, type CaptureRule } from '@/lib/capture/sources';
import { editTransaction, type EditInput } from '@/lib/inbox/edit';
import { fakeDb } from '@/lib/test/fake-db';
import { clearMatch, sameShop, suggestions, type Purchase, type RefundItem } from './match';
import { confirmRefund, fileRefunds, undoRefund } from './write';

const CARD = '22222222-2222-4222-8222-222222222222';
const WALLET = '33333333-3333-4333-8333-333333333333';
const HOLD = '11111111-1111-4111-8111-111111111111';
const BACK = '44444444-4444-4444-8444-444444444444';
const FOOD = '66666666-6666-4666-8666-666666666666';
const RIDES = '77777777-7777-4777-8777-777777777777';
const NOW = Date.parse('2026-11-29T04:00:00Z');
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();

const bought = (over: Partial<Purchase> = {}): Purchase => ({ id: HOLD, accountId: CARD, amount: 51_000, remaining: 51_000, at: at(30), merchant: 'SAMPLE RIDES', categoryId: null, status: 'pending', ...over });
const money: RefundItem = { accountId: CARD, amount: 51_000, at: at(5), merchant: 'Sample Rides' };

describe('matching a refund', () => {
  it('needs the whole shorter name, not one shared word or filler', () => {
    expect(sameShop('SAMPLE RIDES', 'Rides Co')).toBe(true);
    expect(sameShop('SAMPLE RIDES', 'Sample Mart')).toBe(false);
    expect(sameShop('Alpha Eatery Riverside', 'Beta Mart Riverside')).toBe(false);
    expect(sameShop('Payment refund', 'refund via card payment')).toBe(false);
  });
  it('files by itself only the one whole purchase on that account from that shop, waiting ones included', () => {
    expect(clearMatch(money, [bought()])?.id).toBe(HOLD);
    expect(clearMatch(money, [bought(), bought({ id: 'second' })])).toBeNull();
    expect(clearMatch(money, [bought({ accountId: WALLET })])).toBeNull();
    expect(clearMatch(money, [bought({ merchant: 'Sample Eatery' })])).toBeNull();
    expect(clearMatch({ ...money, amount: 1_000 }, [bought()])).toBeNull();
    expect(clearMatch({ ...money, merchant: null }, [bought()])).toBeNull();
    expect(clearMatch(money, [bought({ remaining: 50_000 })])).toBeNull();
  });
  it('suggests purchases with enough left, the same account and shop first', () => {
    const list = suggestions({ ...money, amount: 1_000 }, [bought({ id: 'other-account', accountId: WALLET }), bought(), bought({ id: 'too-little', remaining: 500 })]);
    expect(list.map((p) => p.id)).toEqual([HOLD, 'other-account']);
  });
});

const world = (hold: Record<string, unknown> = {}) => ({
  accounts: [{ id: CARD, archived_at: null }, { id: WALLET, archived_at: null }],
  categories: [{ id: FOOD, name: 'Food', archived_at: null }, { id: RIDES, name: 'Rides', archived_at: null }],
  loans: [] as Record<string, unknown>[],
  loan_events: [] as Record<string, unknown>[],
  transactions: [
    { id: HOLD, account_id: CARD, amount: -51_000, kind: 'expense', status: 'pending', category_id: null, transfer_peer_id: null, refund_of: null, refund_skip: false, occurred_at: at(30), merchant: 'SAMPLE RIDES', source: 'notification', ...hold },
    { id: BACK, account_id: CARD, amount: 51_000, kind: 'income', status: 'pending', category_id: null, transfer_peer_id: null, refund_of: null, refund_auto: false, refund_skip: false, occurred_at: at(5), merchant: 'Sample Rides', source: 'notification' },
  ] as Record<string, unknown>[],
});

describe('a card hold and its reversal', () => {
  it('cancel out by themselves while both are still waiting', async () => {
    const w = world();
    expect(await fileRefunds(fakeDb(w), NOW)).toBe(1);
    expect(w.transactions[0]).toMatchObject({ status: 'confirmed', category_id: null, kind: 'expense' });
    expect(w.transactions[1]).toMatchObject({ status: 'confirmed', category_id: null, kind: 'expense', refund_of: HOLD, refund_auto: true });
  });

  it('go back to waiting with "Not a refund", and are not filed again', async () => {
    const w = world();
    await fileRefunds(fakeDb(w), NOW);
    expect(await undoRefund(fakeDb(w), BACK)).toEqual({ ok: true });
    expect(w.transactions.map((t) => t.status)).toEqual(['pending', 'pending']);
    expect(w.transactions[1]).toMatchObject({ kind: 'income', refund_of: null, refund_skip: true });
    expect(await fileRefunds(fakeDb(w), NOW)).toBe(0);
  });

  it('leave a part refund of a waiting charge until you say the category, then count both there', async () => {
    const w = world();
    Object.assign(w.transactions[1]!, { amount: 1_000 });
    expect(await fileRefunds(fakeDb(w), NOW)).toBe(0);
    expect(await confirmRefund(fakeDb(w), { txnId: BACK, purchaseId: HOLD })).toHaveProperty('error');
    expect(await confirmRefund(fakeDb(w), { txnId: BACK, purchaseId: HOLD, categoryId: RIDES })).toEqual({ ok: true });
    expect(w.transactions.map((t) => [t.status, t.category_id])).toEqual([['confirmed', RIDES], ['confirmed', RIDES]]);
  });
});

describe('refunding', () => {
  it("counts in the purchase's category and never gives back more than was paid", async () => {
    const w = world({ status: 'confirmed', category_id: RIDES });
    Object.assign(w.transactions[1]!, { amount: 60_000 });
    expect(await confirmRefund(fakeDb(w), { txnId: BACK, purchaseId: HOLD, categoryId: FOOD })).toHaveProperty('error');
    Object.assign(w.transactions[1]!, { amount: 20_000 });
    expect(await confirmRefund(fakeDb(w), { txnId: BACK, purchaseId: HOLD, categoryId: FOOD })).toEqual({ ok: true });
    expect(w.transactions[1]).toMatchObject({ category_id: RIDES, kind: 'expense', amount: 20_000 });
  });
  it('needs a category with no purchase', async () => {
    const w = world();
    expect(await confirmRefund(fakeDb(w), { txnId: BACK, purchaseId: null })).toHaveProperty('error');
    expect(await confirmRefund(fakeDb(w), { txnId: BACK, purchaseId: null, categoryId: FOOD })).toEqual({ ok: true });
  });
});

describe('editing', () => {
  const input = (over: Partial<EditInput>): EditInput => ({ id: BACK, merchant: 'Sample Rides', amount: '200', direction: 'in', accountId: CARD, date: '2026-11-29', time: '11:00', note: '', ...over });
  const filed = async () => {
    const w = world({ status: 'confirmed', category_id: RIDES });
    Object.assign(w.transactions[1]!, { amount: 20_000 });
    await confirmRefund(fakeDb(w), { txnId: BACK, purchaseId: HOLD });
    return w;
  };

  it('keeps a refund a refund', async () => {
    const w = await filed();
    expect(await editTransaction(fakeDb(w), input({ amount: '150', categoryId: RIDES }))).toEqual({ ok: true });
    expect(w.transactions[1]).toMatchObject({ kind: 'expense', amount: 15_000, refund_of: HOLD });
  });
  it('turns it into income when you say it is not a refund', async () => {
    const w = await filed();
    expect(await editTransaction(fakeDb(w), input({ categoryId: null, refund: { as: 'none' } }))).toEqual({ ok: true });
    expect(w.transactions[1]).toMatchObject({ kind: 'income', refund_of: null, refund_skip: true });
  });
  it("moves the refund with its purchase's category, and holds the purchase at what was refunded", async () => {
    const w = await filed();
    const purchase = input({ id: HOLD, direction: 'out', amount: '510', merchant: 'SAMPLE RIDES' });
    expect(await editTransaction(fakeDb(w), { ...purchase, amount: '100' })).toHaveProperty('error');
    expect(await editTransaction(fakeDb(w), { ...purchase, categoryId: FOOD })).toEqual({ ok: true });
    expect(w.transactions.map((t) => t.category_id)).toEqual([FOOD, FOOD]);
  });
});

describe('rules that name an account', () => {
  const base: CaptureRule = { id: 'r', source: null, matchText: 'sample', words: ['sample'], action: 'record', categoryId: null, kind: 'spending', fromAccountId: CARD };
  const parsed = { source: 'maya' as const, direction: 'out' as const, amount: 100, counterparty: null, counterpartyLast4: null, accountHint: null, ref: null, accountName: null };
  const config = { ...defaultConfig('maya'), accountId: WALLET };

  it('put spending on the account the rule names, whatever the source says', () => {
    const d = decide({ source: 'maya', amount: 100, direction: 'out', text: 'sample' }, config, [base]);
    expect(d.keep && placeCapture(d, parsed as never, config, [{ id: CARD, name: 'Card', institution: null, last4: null }]).accountId).toBe(CARD);
  });
  it('keep a refund waiting as negative spending, never as income', () => {
    const rule: CaptureRule = { ...base, kind: 'refund', fromAccountId: null, toAccountId: CARD, autoConfirm: true };
    const d = decide({ source: 'maya', amount: 100, direction: 'in', text: 'sample reversal' }, { ...config, autoConfirm: true }, [rule]);
    expect(d).toMatchObject({ keep: true, status: 'pending', refund: true });
    const row = d.keep ? buildRow({ id: 'x', parsed: { ...parsed, direction: 'in' } as never, decision: d, accountId: CARD, postTime: NOW, hash: 'h' }) : null;
    expect(row).toMatchObject({ kind: 'expense', amount: 100, status: 'pending' });
  });
});
