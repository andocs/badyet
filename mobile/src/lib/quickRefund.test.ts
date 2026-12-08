import { describe, expect, it } from 'vitest';
import { client, find } from './fakeClient';
import { addRefund } from './quickRefund';

const ID = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const base = { id: ID, accountId: ACCOUNT, amount: '145', merchant: 'Coffee shop', purchaseId: null, categoryId: null };

describe('addRefund', () => {
  it('writes nothing for a bad amount or no account', async () => {
    const { supabase, log } = client({});
    expect(await addRefund(supabase, { ...base, amount: '0' })).toHaveProperty('error');
    expect(await addRefund(supabase, { ...base, accountId: null })).toHaveProperty('error');
    expect(log).toHaveLength(0);
  });

  it('takes the row out again when it cannot be filed', async () => {
    // With no purchase and no category, the shared rules refuse it.
    const { supabase, log } = client({ 'transactions:select': { data: { id: ID, amount: 14_500, kind: 'income', status: 'pending', category_id: null, transfer_peer_id: null, refund_of: null } } });
    expect(await addRefund(supabase, base)).toHaveProperty('error');
    expect(find(log, 'transactions', 'insert')?.args[0]).toMatchObject({ id: ID, amount: 14_500, kind: 'income', status: 'pending' });
    expect(find(log, 'transactions', 'delete')).toBeDefined();
  });
});
