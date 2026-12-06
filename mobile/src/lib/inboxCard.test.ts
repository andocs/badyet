import { describe, expect, it } from 'vitest';
import { CARD_PAYMENT_HOW } from '@/lib/capture/transfer-category';
import { fakeDb } from '@/lib/test/fake-db';
import { buildInbox, confirmTransaction, type Row } from './inbox';

const BANK = '11111111-1111-1111-1111-111111111111';
const CARD = '22222222-2222-2222-2222-222222222222';
const CAT = '33333333-3333-3333-3333-333333333333';
const ITEM = '44444444-4444-4444-4444-444444444441';
const world = () => ({
  transactions: [{ id: ITEM, account_id: BANK, amount: -200_000, occurred_at: new Date().toISOString(), merchant: 'Sample', kind: 'expense', category_id: null, transfer_peer_id: null, source: 'notification', status: 'pending' }] as Record<string, unknown>[],
  categories: [{ id: CAT, name: 'Credit card payment', archived_at: null }, { id: 'c', name: 'Transfer', archived_at: null }] as Record<string, unknown>[],
  accounts: [{ id: BANK, name: 'Bank', institution: null, archived_at: null }, { id: CARD, name: 'Card', institution: null, archived_at: null }] as Record<string, unknown>[],
  category_groups: [] as Record<string, unknown>[],
  merchant_rules: [] as Record<string, unknown>[],
});

describe('paying a credit card', () => {
  it('is not recorded by the category, which would save only one side and leave what you owe as it was', async () => {
    const w = world();
    const r = await confirmTransaction(fakeDb(w), { id: ITEM, categoryId: CAT, rule: false, note: '', asTransfer: false, otherAccountId: null });
    expect(r).toEqual({ error: CARD_PAYMENT_HOW });
    expect(w.transactions).toMatchObject([{ status: 'pending', kind: 'expense' }]);
  });

  it('is recorded on both sides by Transfer with the card as the other account', async () => {
    const w = world();
    const r = await confirmTransaction(fakeDb(w), { id: ITEM, categoryId: null, rule: false, note: '', asTransfer: true, otherAccountId: CARD, newId: 'a0000000-0000-4000-8000-000000000001' });
    expect(r).toEqual({ ok: true });
    expect(w.transactions.map((t) => [t.account_id, t.amount])).toEqual([[BANK, -200_000], [CARD, 200_000]]);
    expect(w.transactions.reduce((s, t) => s + (t.amount as number), 0)).toBe(0);
  });

  it('is never suggested as a category', () => {
    const rows: Row[] = [{ id: ITEM, account_id: BANK, occurred_at: new Date().toISOString(), amount: -200_000, merchant: 'Sample', kind: 'expense', category_id: null, transfer_peer_id: null, source: 'notification', status: 'pending', note: null }];
    const accounts = [{ id: BANK, name: 'Bank' }];
    const rule = [{ id: 'r', pattern: 'sample', category_id: CAT, account_id: null, priority: 0 }];
    // Offered categories leave it out, so a rule or past habit that points at it suggests nothing.
    expect(buildInbox(rows, [{ id: 'x', name: 'Food' }], accounts, rule, [])[0]).toMatchObject({ categoryId: null, guess: null });
    expect(buildInbox(rows, [{ id: CAT, name: 'Credit card payment' }], accounts, rule, [])[0]).toMatchObject({ categoryId: CAT });
  });
});
