import type { SupabaseClient } from '@supabase/supabase-js';
import { isBuiltInCategory } from '@/lib/capture/transfer-category';
import { formatPesos, money } from '@/lib/domain/money';
import { isLoanTxn } from '@/lib/lending/write';
import { loadRefunds } from './data';
import { clearMatch } from './match';

/** Every write for refunds, shared by the web, the phone and capture. Row-level security keeps queries to your own rows. */
export type Result = { ok: true } | { error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAILED = 'Could not save that. Try again.';
const NEEDS_UPDATE = 'Refunds need the latest database update (the rev-63 migration).';

interface Txn {
  id: string;
  amount: number;
  kind: string;
  status: string;
  category_id: string | null;
  transfer_peer_id: string | null;
  refund_of: string | null;
}
const COLUMNS = 'id, amount, kind, status, category_id, transfer_peer_id, refund_of';

export interface RefundInput {
  txnId: string;
  /** The purchase it gives money back for; null = none here, only a category. */
  purchaseId: string | null;
  /** Needed with no purchase, and for part of a purchase that has no category yet. */
  categoryId?: string | null;
  note?: string;
  /** true when the app files it by itself. */
  auto?: boolean;
}

export interface RefundPlan {
  txn: Txn;
  purchase: Txn | null;
  categoryId: string | null;
}

/** The purchase's money already given back, leaving one refund out. */
async function givenBack(supabase: SupabaseClient, purchaseId: string, except: string): Promise<number> {
  const r = await supabase.from('transactions').select('id, amount').eq('refund_of', purchaseId);
  return ((r.data ?? []) as { id: string; amount: number }[]).filter((x) => x.id !== except).reduce((s, x) => s + x.amount, 0);
}

/** Checks a refund and works out where it counts. Writes nothing. `amount` is the new one when the item is being edited. */
export async function planRefund(supabase: SupabaseClient, input: RefundInput, amount?: number): Promise<RefundPlan | { error: string }> {
  if (!UUID.test(input.txnId)) return { error: 'That transaction was not found.' };
  const found = await supabase.from('transactions').select(COLUMNS).eq('id', input.txnId).maybeSingle();
  if (found.error) return { error: NEEDS_UPDATE };
  const txn = found.data as Txn | null;
  if (!txn || txn.status === 'ignored' || txn.amount <= 0) return { error: 'Only money that came in can be a refund.' };
  if (txn.transfer_peer_id) return { error: 'That one is a move between your own accounts.' };
  if (await isLoanTxn(supabase, txn.id)) return { error: 'That one is part of a loan.' };
  const back = amount ?? txn.amount;

  let purchase: Txn | null = null;
  let full = false;
  if (input.purchaseId) {
    const r = UUID.test(input.purchaseId) ? await supabase.from('transactions').select(COLUMNS).eq('id', input.purchaseId).maybeSingle() : null;
    purchase = (r?.data as Txn | null) ?? null;
    if (!purchase || purchase.status === 'ignored' || purchase.kind !== 'expense' || purchase.amount >= 0 || purchase.transfer_peer_id) return { error: 'That purchase was not found.' };
    const left = -purchase.amount - (await givenBack(supabase, purchase.id, txn.id));
    if (back > left) return { error: `Only ${formatPesos(money(Math.max(0, left)))} of that purchase is left to refund.` };
    full = back === -purchase.amount;
  }

  let categoryId = purchase?.category_id ?? null;
  if (!categoryId && input.categoryId) {
    const cat = UUID.test(input.categoryId) ? await supabase.from('categories').select('name').eq('id', input.categoryId).is('archived_at', null).maybeSingle() : null;
    if (!cat?.data || isBuiltInCategory(cat.data.name as string)) return { error: 'That category was not found.' };
    categoryId = input.categoryId;
  }
  // A whole purchase given back needs no category: the two cancel out.
  if (!categoryId && !full) return { error: purchase ? 'Pick the category the purchase counts in.' : 'Pick the category the money goes back to.' };
  return { txn, purchase, categoryId };
}

/** A purchase that a refund had cancelled out (it has no category) goes back to waiting once nothing cancels it. */
async function release(supabase: SupabaseClient, purchaseId: string, except: string): Promise<void> {
  const r = await supabase.from('transactions').select(COLUMNS).eq('id', purchaseId).maybeSingle();
  const p = r.data as Txn | null;
  if (!p || p.category_id !== null || p.status !== 'confirmed') return;
  if ((await givenBack(supabase, purchaseId, except)) === 0) await supabase.from('transactions').update({ status: 'pending', confirmed_at: null }).eq('id', purchaseId);
}

/** Writes a checked refund. A purchase still waiting in the Inbox is confirmed with it, so the two always count together. */
export async function applyRefund(supabase: SupabaseClient, plan: RefundPlan, extra: { auto?: boolean; note?: string } = {}): Promise<Result> {
  const now = new Date().toISOString();
  const { txn, purchase, categoryId } = plan;
  if (txn.refund_of && txn.refund_of !== purchase?.id) await release(supabase, txn.refund_of, txn.id);
  const note = extra.note === undefined ? {} : { note: extra.note.trim().slice(0, 200) || null };
  const mine = await supabase
    .from('transactions')
    .update({ kind: 'expense', category_id: categoryId, status: 'confirmed', confirmed_at: now, budget_line_id: null, refund_of: purchase?.id ?? null, refund_auto: extra.auto === true, ...note })
    .eq('id', txn.id);
  if (mine.error) return { error: NEEDS_UPDATE };
  if (purchase && (purchase.status === 'pending' || purchase.category_id !== categoryId)) {
    const theirs = await supabase.from('transactions').update({ status: 'confirmed', confirmed_at: now, category_id: categoryId }).eq('id', purchase.id);
    if (theirs.error) return { error: 'The refund was saved, but the purchase was not confirmed. Confirm it in the Inbox.' };
  }
  return { ok: true };
}

export async function confirmRefund(supabase: SupabaseClient, input: RefundInput): Promise<Result> {
  const plan = await planRefund(supabase, input);
  return 'error' in plan ? plan : applyRefund(supabase, plan, { auto: input.auto, note: input.note });
}

/** "Not a refund": it goes back to waiting as money in, and is never filed by itself again. */
export async function undoRefund(supabase: SupabaseClient, txnId: string): Promise<Result> {
  if (!UUID.test(txnId)) return { error: 'That transaction was not found.' };
  const found = await supabase.from('transactions').select(COLUMNS).eq('id', txnId).maybeSingle();
  if (found.error) return { error: NEEDS_UPDATE };
  const t = found.data as Txn | null;
  if (!t || t.kind !== 'expense' || t.amount <= 0) return { error: 'That one is not a refund.' };
  const r = await supabase.from('transactions').update({ status: 'pending', confirmed_at: null, kind: 'income', category_id: null, refund_of: null, refund_auto: false, refund_skip: true }).eq('id', txnId);
  if (r.error) return { error: FAILED };
  if (t.refund_of) await release(supabase, t.refund_of, txnId);
  return { ok: true };
}

const AUTO_DAYS = 7;

/**
 * Files the refunds that clearly match one purchase (see clearMatch), waiting ones included, so a card hold and its reversal cancel
 * out. Run after captures are sent. Returns how many were filed; does nothing before the database update.
 */
export async function fileRefunds(supabase: SupabaseClient, now = Date.now()): Promise<number> {
  const waiting = await supabase
    .from('transactions')
    .select('id, account_id, amount, occurred_at, merchant, source')
    .eq('status', 'pending')
    .eq('refund_skip', false)
    .gt('amount', 0)
    .is('transfer_peer_id', null)
    .in('source', ['notification', 'import'])
    .gte('occurred_at', new Date(now - AUTO_DAYS * 86_400_000).toISOString())
    .order('occurred_at');
  const list = (waiting.data ?? []) as { id: string; account_id: string; amount: number; occurred_at: string; merchant: string | null }[];
  if (waiting.error || list.length === 0) return 0;
  const { ready, purchases } = await loadRefunds(supabase, now);
  if (!ready) return 0;
  const used = new Set<string>();
  let filed = 0;
  for (const r of list) {
    const match = clearMatch({ accountId: r.account_id, amount: r.amount, at: r.occurred_at, merchant: r.merchant }, purchases.filter((p) => !used.has(p.id)));
    if (!match) continue;
    const done = await confirmRefund(supabase, { txnId: r.id, purchaseId: match.id, auto: true });
    if ('error' in done) continue;
    used.add(match.id);
    filed += 1;
  }
  return filed;
}

/** Takes a refund off its purchase while it is being filed as something else. It is not filed by itself again. */
export async function detachRefund(supabase: SupabaseClient, txnId: string, purchaseId: string | null): Promise<void> {
  const r = await supabase.from('transactions').update({ refund_of: null, refund_auto: false, refund_skip: true }).eq('id', txnId);
  if (!r.error && purchaseId) await release(supabase, purchaseId, txnId);
}

/** A refund's own link, or null (also before the database update). */
export async function refundLinkOf(supabase: SupabaseClient, txnId: string): Promise<{ purchaseId: string | null; auto: boolean }> {
  const r = await supabase.from('transactions').select('refund_of, refund_auto').eq('id', txnId).maybeSingle();
  const row = r.data as { refund_of?: string | null; refund_auto?: boolean } | null;
  return { purchaseId: row?.refund_of ?? null, auto: row?.refund_auto === true };
}

/** What has been given back from a purchase, and the refunds that did it. */
export async function refundsOf(supabase: SupabaseClient, purchaseId: string): Promise<{ ids: string[]; total: number }> {
  const r = await supabase.from('transactions').select('id, amount').eq('refund_of', purchaseId);
  const list = (r.error ? [] : (r.data ?? [])) as { id: string; amount: number }[];
  return { ids: list.map((x) => x.id), total: list.reduce((s, x) => s + x.amount, 0) };
}
