import type { SupabaseClient } from '@supabase/supabase-js';
import { parsePesos } from '@/lib/domain/money';
import { confirmRefund, type Result } from '@/lib/refunds/write';

const MAX = 100_000_000_000;

/**
 * A refund typed into Quick add: the money in is written as waiting, then filed as a refund with the same rules as the Inbox.
 * When filing is refused the row is taken out again, so nothing is left behind.
 */
export async function addRefund(
  supabase: SupabaseClient,
  input: { id: string; accountId: string | null; amount: string; merchant: string | null; purchaseId: string | null; categoryId: string | null },
): Promise<Result> {
  const amount = parsePesos(input.amount.trim());
  if (amount === undefined || amount <= 0 || amount > MAX) return { error: 'Enter an amount above zero, like 250 or 1,250.50.' };
  if (!input.accountId) return { error: 'Pick the account the money came back into.' };
  const added = await supabase.from('transactions').insert({
    id: input.id,
    account_id: input.accountId,
    occurred_at: new Date().toISOString(),
    amount,
    merchant: input.merchant,
    kind: 'income',
    category_id: null,
    source: 'manual',
    status: 'pending',
  });
  if (added.error) return { error: 'Could not save that. Try again.' };
  const filed = await confirmRefund(supabase, { txnId: input.id, purchaseId: input.purchaseId, categoryId: input.categoryId });
  if ('error' in filed) await supabase.from('transactions').delete().eq('id', input.id);
  return filed;
}
