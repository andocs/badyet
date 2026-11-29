import type { SupabaseClient } from '@supabase/supabase-js';
import { REFUND_WINDOW_MS, type Purchase } from './match';

/** What the Inbox and the edit form need to know about refunds. */
export interface RefundData {
  /** false until the database has the refunds update. */
  ready: boolean;
  /** Purchases from the last 90 days, waiting ones included, with what is left of each. */
  purchases: Purchase[];
  /** By refund transaction id: the purchase it is for, and whether the app filed it. */
  links: Record<string, { purchaseId: string; auto: boolean }>;
  /** Purchases that have had money given back. */
  refunded: string[];
}

export const NO_REFUNDS: RefundData = { ready: false, purchases: [], links: {}, refunded: [] };

const rows = <T,>(r: { data: unknown }): T[] => (r.data ?? []) as T[];

export async function loadRefunds(supabase: SupabaseClient, now = Date.now()): Promise<RefundData> {
  const linkRes = await supabase.from('transactions').select('id, refund_of, refund_auto, amount').not('refund_of', 'is', null);
  if (linkRes.error) return NO_REFUNDS;
  const bought = await supabase
    .from('transactions')
    .select('id, account_id, amount, occurred_at, merchant, category_id, status')
    .eq('kind', 'expense')
    .neq('status', 'ignored')
    .lt('amount', 0)
    .is('transfer_peer_id', null)
    .gte('occurred_at', new Date(now - REFUND_WINDOW_MS - 86_400_000).toISOString())
    .order('occurred_at', { ascending: false })
    .limit(500);
  const given = new Map<string, number>();
  const links: RefundData['links'] = {};
  for (const l of rows<{ id: string; refund_of: string; refund_auto: boolean; amount: number }>(linkRes)) {
    links[l.id] = { purchaseId: l.refund_of, auto: l.refund_auto };
    given.set(l.refund_of, (given.get(l.refund_of) ?? 0) + l.amount);
  }
  const purchases = rows<{ id: string; account_id: string; amount: number; occurred_at: string; merchant: string | null; category_id: string | null; status: 'pending' | 'confirmed' }>(bought)
    .map((p) => ({ id: p.id, accountId: p.account_id, amount: -p.amount, remaining: -p.amount - (given.get(p.id) ?? 0), at: p.occurred_at, merchant: p.merchant, categoryId: p.category_id, status: p.status }));
  return { ready: true, purchases, links, refunded: [...given.keys()] };
}
