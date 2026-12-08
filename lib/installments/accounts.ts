import type { SupabaseClient } from '@supabase/supabase-js';
import { stableColor } from '@/lib/accounts/order';
import { ACCOUNT_COLORS, cardView } from '@/lib/accounts/v13';
import { money, type Money } from '@/lib/domain/money';
import { balanceNow } from '@/lib/engine/balances';

/** An account as a card in the loan form's card stack. */
export interface LoanAccount {
  id: string;
  name: string;
  kind: string;
  color: string;
  /** What it holds; for a credit card, what is owed. */
  balance: Money;
  owed: boolean;
}

const KINDS: Record<string, string> = { ewallet: 'E-wallet', debit: 'Debit', savings: 'Savings', credit: 'Credit card', cash: 'Cash' };

export async function loadLoanAccounts(supabase: SupabaseClient): Promise<LoanAccount[]> {
  const [accounts, anchorRes] = await Promise.all([
    supabase.from('accounts').select('id, name, kind, last4, color').is('archived_at', null).order('sort').order('created_at'),
    supabase.from('balance_anchors').select('account_id, as_of, amount'),
  ]);
  if (accounts.error) throw accounts.error;
  if (anchorRes.error) throw anchorRes.error;
  const anchors = (anchorRes.data ?? []) as { account_id: string; as_of: string; amount: number }[];
  const earliest = anchors.map((x) => x.as_of).sort()[0];
  const txRes = earliest
    ? await supabase.from('transactions').select('account_id, occurred_at, amount, status').neq('status', 'ignored').gte('occurred_at', earliest)
    : { data: [], error: null };
  if (txRes.error) throw txRes.error;
  const txns = (txRes.data ?? []) as { account_id: string; occurred_at: string; amount: number; status: 'pending' | 'confirmed' | 'ignored' }[];
  return ((accounts.data ?? []) as { id: string; name: string; kind: string; last4: string | null; color: string | null }[]).map((a) => {
    const view = cardView(
      a.kind,
      balanceNow(
        anchors.filter((x) => x.account_id === a.id).map((x) => ({ asOf: x.as_of, amount: money(x.amount) })),
        txns.filter((t) => t.account_id === a.id).map((t) => ({ occurredAt: t.occurred_at, amount: money(t.amount), status: t.status })),
      ),
    );
    return {
      id: a.id,
      name: a.name,
      kind: `${KINDS[a.kind] ?? a.kind}${a.last4 ? ` ·· ${a.last4}` : ''}`,
      color: a.color ?? stableColor(a.id, ACCOUNT_COLORS.slice(0, 6)),
      balance: view.figure,
      owed: view.owed,
    };
  });
}
