import type { SupabaseClient } from "@supabase/supabase-js";
import { addMonths, makeDate, monthOf, type IsoDate, type YearMonth } from "@/lib/domain/dates";
import { manilaDate } from "@/lib/now/summary";

/** What you spent in past months, by category. Spending only: transfers (card payments, lending) and income are not in it. */
export interface MonthSpend {
  month: YearMonth;
  /** Centavos, less refunds. */
  total: number;
  /** Biggest first. */
  categories: { id: string | null; name: string; amount: number }[];
}

export interface SpendRow {
  occurredAt: string;
  /** Negative = spent. */
  amount: number;
  categoryId: string | null;
}

const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthTitle = (month: YearMonth): string => `${NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** Newest month first, from this month back to the first with anything in it. */
export function monthlySpend(rows: readonly SpendRow[], names: ReadonlyMap<string, string>, today: IsoDate, count = 12): MonthSpend[] {
  const by = new Map<string, Map<string | null, number>>();
  for (const r of rows) {
    const month = monthOf(manilaDate(r.occurredAt));
    const cats = by.get(month) ?? new Map<string | null, number>();
    cats.set(r.categoryId, (cats.get(r.categoryId) ?? 0) - r.amount);
    by.set(month, cats);
  }
  const current = monthOf(today);
  const months = Array.from({ length: count }, (_, i) => addMonths(current, -i));
  const oldest = months.reduce((at, m, i) => (by.has(m) ? i : at), 0);
  return months.slice(0, oldest + 1).map((month) => {
    const categories = [...(by.get(month) ?? [])]
      .map(([id, amount]) => ({ id, name: id === null ? "No category" : (names.get(id) ?? "Removed category"), amount }))
      .sort((a, b) => b.amount - a.amount);
    return { month, total: categories.reduce((s, c) => s + c.amount, 0), categories };
  });
}

const PAGE = 1000;

export async function loadHistory(supabase: SupabaseClient, today: IsoDate): Promise<MonthSpend[]> {
  const from = new Date(`${makeDate(addMonths(monthOf(today), -11), 1)}T00:00:00+08:00`).toISOString();
  const rows: SpendRow[] = [];
  for (let at = 0; ; at += PAGE) {
    const r = await supabase.from("transactions").select("id, occurred_at, amount, category_id").eq("kind", "expense").eq("status", "confirmed").gte("occurred_at", from).order("occurred_at").order("id").range(at, at + PAGE - 1);
    if (r.error) throw new Error("Could not load your past spending.");
    const page = (r.data ?? []) as { occurred_at: string; amount: number; category_id: string | null }[];
    rows.push(...page.map((t) => ({ occurredAt: t.occurred_at, amount: t.amount, categoryId: t.category_id })));
    if (page.length < PAGE) break;
  }
  // Archived categories too: old spending keeps its name.
  const cats = await supabase.from("categories").select("id, name");
  if (cats.error) throw new Error("Could not load your past spending.");
  return monthlySpend(rows, new Map(((cats.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name])), today);
}
