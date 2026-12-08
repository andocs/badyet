import type { SupabaseClient } from "@supabase/supabase-js";
import { addMonths, makeDate, monthOf, type IsoDate, type YearMonth } from "@/lib/domain/dates";
import { manilaDate } from "@/lib/now/summary";

/** The History screen's maths. Spending only: confirmed expenses, less refunds. Transfers (card payments, lending) and income are not in it. */
export interface SpendRow {
  id: string;
  date: IsoDate;
  /** Centavos. Negative = spent, positive = a refund. */
  amount: number;
  categoryId: string | null;
  accountId: string;
  merchant: string | null;
}

export interface HistoryData {
  today: IsoDate;
  /** Oldest first. */
  rows: SpendRow[];
  categories: Record<string, string>;
  accounts: Record<string, string>;
}

export type Range = 1 | 3 | 6 | 12;

export interface Slice {
  key: string;
  name: string;
  /** Centavos spent, less refunds. Always above zero. */
  amount: number;
  color: string;
  /** Newest first. */
  rows: SpendRow[];
}

const SERIES = ["#4A7FE8", "#C08A12", "#12987A", "#9A6BE0", "#D4568F"];
const OTHER = "#64748B";
export const seriesColor = (i: number): string => SERIES[i] ?? OTHER;

const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (month: YearMonth): string => NAMES[Number(month.slice(5, 7)) - 1]!;
export const monthShort = (month: YearMonth): string => monthName(month).slice(0, 3);
export const monthTitle = (month: YearMonth): string => `${monthName(month)} ${month.slice(0, 4)}`;

const dayOf = (date: IsoDate): number => Number(date.slice(8, 10));
const monthDays = (month: YearMonth): number => dayOf(makeDate(month, 31));
const between = (rows: readonly SpendRow[], from: IsoDate, to: IsoDate) => rows.filter((r) => r.date >= from && r.date <= to);
const spent = (rows: readonly SpendRow[]): number => rows.reduce((s, r) => s - r.amount, 0);

/** The oldest month the stepper goes back to. */
export const firstMonth = (data: HistoryData): YearMonth => (data.rows[0] ? monthOf(data.rows[0].date) : monthOf(data.today));

function grouped(rows: readonly SpendRow[], keyOf: (r: SpendRow) => string) {
  const by = new Map<string, SpendRow[]>();
  for (const r of rows) {
    const key = keyOf(r);
    const list = by.get(key);
    if (list) list.push(r);
    else by.set(key, [r]);
  }
  return [...by].map(([key, list]) => ({ key, amount: spent(list), rows: [...list].reverse() }));
}

/** The five biggest, then everything else as "Other". A group that was refunded to nothing or less has no slice. */
function slices(rows: readonly SpendRow[], keyOf: (r: SpendRow) => string, nameOf: (key: string) => string): { slices: Slice[]; groups: number } {
  const all = grouped(rows, keyOf).filter((g) => g.amount > 0).sort((a, b) => b.amount - a.amount);
  const out: Slice[] = all.slice(0, 5).map((g, i) => ({ ...g, name: nameOf(g.key), color: seriesColor(i) }));
  const rest = all.slice(5);
  if (rest.length > 0) {
    out.push({
      key: "other",
      name: "Other",
      color: OTHER,
      amount: rest.reduce((s, g) => s + g.amount, 0),
      rows: rest.flatMap((g) => g.rows).sort((a, b) => b.date.localeCompare(a.date)),
    });
  }
  return { slices: out, groups: all.length };
}

function cumulative(rows: readonly SpendRow[], month: YearMonth, days: number): number[] {
  let at = 0;
  return Array.from({ length: days }, (_, i) => {
    const day = makeDate(month, i + 1);
    at += spent(between(rows, day, day));
    return at;
  });
}

/** Everything on the screen for the `range` months that end with `month`. */
export function historyView(data: HistoryData, month: YearMonth, range: Range) {
  const { rows, today } = data;
  const soFar = month === monthOf(today);
  const first = firstMonth(data);
  const startMonth = addMonths(month, 1 - range);
  const end = soFar ? today : makeDate(month, 31);
  const period = between(rows, makeDate(startMonth, 1), end);
  const total = spent(period);
  // Days before your first month with anything in it do not thin out the daily figure.
  const from = makeDate(first > startMonth ? first : startMonth, 1);
  const days = Math.round((Date.parse(end) - Date.parse(from)) / 86_400_000) + 1;

  // The same length of time just before, cut at the same day when the period is still running. Only when there are records for all of it.
  const prevStart = addMonths(startMonth, -range);
  const prevLast = addMonths(month, -range);
  const previous = prevStart < first ? null : spent(between(rows, makeDate(prevStart, 1), makeDate(prevLast, soFar ? dayOf(today) : 31)));
  const before = range === 1 ? monthShort(prevLast) : range === 12 ? "the year before" : `the ${range} months before`;

  const label = range === 1 ? monthTitle(month) : `${monthShort(startMonth)}${startMonth.slice(0, 4) === month.slice(0, 4) ? "" : ` ${startMonth.slice(0, 4)}`} to ${monthShort(month)} ${month.slice(0, 4)}`;
  const shortLabel = range === 1 && month.slice(0, 4) === today.slice(0, 4) ? monthName(month) : label;

  const category = slices(period, (r) => r.categoryId ?? "none", (k) => (k === "none" ? "No category" : (data.categories[k] ?? "Removed category")));
  const account = slices(period, (r) => r.accountId, (k) => data.accounts[k] ?? "Removed account");

  const places = grouped(period.filter((r) => r.merchant?.trim()), (r) => r.merchant!.trim().toLowerCase())
    .filter((g) => g.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5)
    .map((g) => ({ name: g.rows[0]!.merchant!.trim(), count: g.rows.filter((r) => r.amount < 0).length, total: g.amount }));

  const last = addMonths(month, -1);
  return {
    label,
    heading: `Spent in ${shortLabel}${soFar ? " so far" : ""}`,
    total,
    count: period.filter((r) => r.amount < 0).length,
    perDay: Math.round(total / days),
    /** Centavos more (positive) or less than before; null when there is nothing to compare with. */
    change: previous === null ? null : total - previous,
    versus: `${before}${soFar ? " by this day" : ""}`,
    categories: category.slices,
    categoryCount: category.groups,
    accounts: account.slices,
    accountCount: account.groups,
    places,
    bars: Array.from({ length: 6 }, (_, i) => {
      const m = addMonths(month, i - 5);
      return { month: m, total: spent(between(rows, makeDate(m, 1), m === monthOf(today) ? today : makeDate(m, 31))) };
    }),
    pace: {
      month,
      previousMonth: last,
      days: Math.max(monthDays(month), monthDays(last)),
      current: cumulative(rows, month, soFar ? dayOf(today) : monthDays(month)),
      previous: cumulative(rows, last, monthDays(last)),
    },
  };
}

/** Where each slice sits on a donut of this radius, with a 2px gap between neighbours. */
export function donutArcs(list: readonly Slice[], radius: number) {
  const around = 2 * Math.PI * radius;
  const total = list.reduce((s, x) => s + x.amount, 0);
  const gap = list.length > 1 ? 2 : 0;
  let at = 0;
  return list.map((x) => {
    const full = (x.amount / total) * around;
    const arc = { key: x.key, name: x.name, color: x.color, percent: Math.round((x.amount / total) * 100), length: Math.max(0.5, full - gap), rest: around - Math.max(0.5, full - gap), offset: at };
    at += full;
    return arc;
  });
}

/** "12.2k" or "900", from centavos. */
export function shortAmount(centavos: number): string {
  const pesos = centavos / 100;
  const sign = pesos < 0 ? "−" : "";
  const n = Math.abs(pesos);
  return n >= 1000 ? `${sign}${Number((n / 1000).toFixed(1))}k` : `${sign}${Math.round(n)}`;
}

/** A round step so that three gridlines reach the biggest value. In centavos. */
export function gridStep(max: number): number {
  const raw = Math.max(max, 30_000) / 3;
  const unit = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * unit).find((s) => s >= raw)!;
}

const PAGE = 1000;
const FAILED = "Could not load your past spending.";

export async function loadHistory(supabase: SupabaseClient, today: IsoDate): Promise<HistoryData> {
  const rows: SpendRow[] = [];
  for (let at = 0; ; at += PAGE) {
    const r = await supabase.from("transactions").select("id, occurred_at, amount, category_id, account_id, merchant").eq("kind", "expense").eq("status", "confirmed").order("occurred_at").order("id").range(at, at + PAGE - 1);
    if (r.error) throw new Error(FAILED);
    const page = (r.data ?? []) as { id: string; occurred_at: string; amount: number; category_id: string | null; account_id: string; merchant: string | null }[];
    rows.push(...page.map((t) => ({ id: t.id, date: manilaDate(t.occurred_at), amount: t.amount, categoryId: t.category_id, accountId: t.account_id, merchant: t.merchant })));
    if (page.length < PAGE) break;
  }
  // Archived ones too: old spending keeps its name.
  const [cats, accts] = await Promise.all([supabase.from("categories").select("id, name"), supabase.from("accounts").select("id, name")]);
  if (cats.error || accts.error) throw new Error(FAILED);
  const names = (data: unknown) => Object.fromEntries(((data ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  return { today, rows, categories: names(cats.data), accounts: names(accts.data) };
}
