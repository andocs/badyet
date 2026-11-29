import type { IsoDate } from '@/lib/domain/dates';
import { formatPesos, money } from '@/lib/domain/money';
import { relativeDay } from '@/lib/now/format';
import { manilaDate } from '@/lib/now/summary';
import type { RefundData } from './data';
import { suggestions, type Purchase, type RefundItem } from './match';

/** What the web and phone refund forms say and offer. */
export const NO_PURCHASE = '';
const peso = (n: number) => formatPesos(money(Math.abs(n)));

export function purchaseLabel(p: Purchase, categories: ReadonlyMap<string, string>, today: IsoDate): string {
  const where = p.status === 'pending' ? 'waiting in the Inbox' : (p.categoryId ? (categories.get(p.categoryId) ?? 'filed') : 'filed');
  return `${p.merchant ?? 'Purchase'} · −${peso(p.amount)} · ${relativeDay(manilaDate(p.at), today)} · ${where}`;
}

/** "Which purchase is it for?": the likely ones first, then "none". The one it is already filed against is always listed. */
export function purchaseOptions(item: RefundItem, data: RefundData, categories: ReadonlyMap<string, string>, today: IsoDate, current?: Purchase | null): { key: string; label: string }[] {
  const list = suggestions(item, data.purchases).slice(0, 12);
  if (current && !list.some((p) => p.id === current.id)) list.unshift(current);
  return [...list.map((p) => ({ key: p.id, label: purchaseLabel(p, categories, today) })), { key: NO_PURCHASE, label: "No purchase here, I'll pick the category" }];
}

/** Whether you have to say the category: with no purchase, or for part of a purchase that has none yet. */
export const needsCategory = (amount: number, p: Purchase | null): boolean => !p || (p.categoryId === null && amount !== p.amount);

/** "What changes" for a refund. */
export function refundEffect(amount: number, p: Purchase | null, categoryName: string | null): string {
  if (p && p.categoryId === null && amount === p.amount) {
    return `They cancel out: neither the ${peso(p.amount)} charge nor the refund counts as spending${p.status === 'pending' ? ', and both leave To check' : ''}.`;
  }
  const where = categoryName ? `${categoryName} spending` : 'Spending in that category';
  const left = p && amount < p.amount ? ` ${peso(p.amount - amount)} of that purchase remains.` : '';
  const also = p?.status === 'pending' ? ' The waiting purchase is confirmed with it.' : '';
  return `${where} goes down by ${peso(amount)} this cutoff. It is not counted as income.${left}${also}`;
}

/** A confirmed or rule-marked refund: negative spending, so an expense with the amount above zero. */
export const isRefundRow = (t: { kind: string; amount: number }): boolean => t.kind === 'expense' && t.amount > 0;

/** The line under an item in All activity. null = nothing to say about refunds. */
export function refundLabel(t: { id: string; kind: string; amount: number; status: string; categoryName: string | null }, data: RefundData): string | null {
  if (!isRefundRow(t) || t.status !== 'confirmed') return null;
  return `Refund · ${t.categoryName ?? (data.links[t.id] ? 'cancelled out' : 'No category')}`;
}

/** "For Sample Eatery −₱250.00, yesterday", for an opened refund. */
export function refundFor(txnId: string, data: RefundData, today: IsoDate): { text: string; auto: boolean } | null {
  const link = data.links[txnId];
  if (!link) return null;
  const p = data.purchases.find((x) => x.id === link.purchaseId);
  return { text: p ? `For ${p.merchant ?? 'a purchase'} −${peso(p.amount)}, ${relativeDay(manilaDate(p.at), today).toLowerCase()}.` : 'For an earlier purchase.', auto: link.auto };
}

export const AUTO_NOTE = 'Filed automatically: same account, same amount, same shop, and only one purchase matched.';
