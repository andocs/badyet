/** Which purchase a refund gives money back for. Pure: the Inbox, the edit form and automatic filing all use it. */

export interface Purchase {
  id: string;
  accountId: string;
  /** What was paid, centavos, positive. */
  amount: number;
  /** What has not been refunded yet. */
  remaining: number;
  /** ISO time. */
  at: string;
  merchant: string | null;
  categoryId: string | null;
  /** "pending" = still waiting in the Inbox, such as a card hold. */
  status: 'pending' | 'confirmed';
}

export interface RefundItem {
  accountId: string;
  /** Centavos, positive. */
  amount: number;
  at: string;
  merchant: string | null;
}

export const REFUND_WINDOW_MS = 90 * 86_400_000;
/** A hold and its reversal can be reported a little out of order. */
const EARLY_MS = 10 * 60_000;

const FILLER = new Set(['the', 'and', 'inc', 'corp', 'com', 'www', 'via', 'payment', 'paid', 'purchase', 'refund', 'reversal', 'card', 'bank', 'instapay', 'pesonet', 'transfer', 'philippines', 'phils', 'online']);

const words = (name: string | null) => (name ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !FILLER.has(w));

/**
 * Whether two messages name the same shop: every word that says something in the shorter name is in the longer one ("Grab" and "GRAB
 * Philippines"). One shared word is not enough, or two shops in the same place would match.
 */
export function sameShop(a: string | null, b: string | null): boolean {
  const [short, long] = [new Set(words(a)), new Set(words(b))].sort((x, y) => x.size - y.size) as [Set<string>, Set<string>];
  return short.size > 0 && [...short].every((w) => long.has(w));
}

const inWindow = (r: RefundItem, p: Purchase) => {
  const gap = Date.parse(r.at) - Date.parse(p.at);
  return gap >= -EARLY_MS && gap <= REFUND_WINDOW_MS;
};

const score = (r: RefundItem, p: Purchase) => (p.accountId === r.accountId ? 4 : 0) + (sameShop(r.merchant, p.merchant) ? 2 : 0) + (p.remaining === r.amount ? 1 : 0);

/** The purchases it could be for, likeliest first: enough left to give back, on the same account or from the same shop. */
export function suggestions(refund: RefundItem, purchases: readonly Purchase[]): Purchase[] {
  return purchases
    .filter((p) => p.remaining >= refund.amount && inWindow(refund, p) && (p.accountId === refund.accountId || sameShop(refund.merchant, p.merchant)))
    .sort((a, b) => score(refund, b) - score(refund, a) || b.at.localeCompare(a.at));
}

/**
 * The one purchase a refund can be filed against without asking: same account, same shop, the whole amount, nothing of it refunded
 * yet, and no other purchase fits. Two that fit, a part refund or a message with no shop name all wait for you.
 */
export function clearMatch(refund: RefundItem, purchases: readonly Purchase[]): Purchase | null {
  const fits = purchases.filter((p) => p.accountId === refund.accountId && p.amount === refund.amount && p.remaining === p.amount && inWindow(refund, p) && sameShop(refund.merchant, p.merchant));
  return fits.length === 1 ? fits[0]! : null;
}

/** The suggestion good enough to open the item as a refund: same account and same shop. */
export function likelyRefund(refund: RefundItem, purchases: readonly Purchase[]): Purchase | null {
  const best = suggestions(refund, purchases)[0];
  return best && best.accountId === refund.accountId && sameShop(refund.merchant, best.merchant) ? best : null;
}
