/** All activity on the web Inbox: the search and filters in the address, their dates, the rows to show and each day's total. */

import { addMonths, isoDate, makeDate, monthOf, periodOf, type IsoDate } from "@/lib/domain/dates";
import { cutoffSettingsFromPaydays } from "@/lib/engine/months";
import { relativeDay, shortDate } from "@/lib/now/format";
import { manilaDate } from "@/lib/now/summary";
import { mergeTransfers, type Mergeable } from "./transfer-rows";

export const PAGE_ROWS = 10;
/** The most the database hands back in one request. Older rows are reached with the filters. */
export const MAX_ROWS = 1000;

export const DATE_PRESETS = [
  { value: "this-cutoff", label: "This cutoff" },
  { value: "last-cutoff", label: "Last cutoff" },
  { value: "this-month", label: "This month" },
  { value: "last-month", label: "Last month" },
] as const;

export interface ActivityFilter {
  /** A shop or a person. */
  q: string;
  /** "" = any date, a preset, or "2026-01-05..2026-01-09". */
  date: string;
  /** Account id, or "". */
  account: string;
  /** Category id, "lending", "transfer", or "". */
  category: string;
  /** Which page of rows, from 1. */
  page: number;
}

export interface DateRange { from: IsoDate; to: IsoDate }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOM = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/;

export function customRange(date: string): DateRange | null {
  const m = CUSTOM.exec(date);
  if (!m) return null;
  try {
    const [from, to] = [isoDate(m[1]!), isoDate(m[2]!)].sort() as [IsoDate, IsoDate];
    return { from, to };
  } catch {
    return null;
  }
}

/** Reads the search params, dropping anything that is not a real filter. */
export function parseFilter(params: Record<string, string | string[] | undefined>): ActivityFilter {
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const d = one("d");
  const c = one("c");
  const n = Number(one("p"));
  return {
    q: one("q").slice(0, 80),
    date: DATE_PRESETS.some((p) => p.value === d) || customRange(d) ? d : "",
    account: UUID.test(one("a")) ? one("a") : "",
    category: c === "lending" || c === "transfer" || UUID.test(c) ? c : "",
    page: Number.isInteger(n) ? Math.min(MAX_ROWS / PAGE_ROWS, Math.max(1, n)) : 1,
  };
}

export function filterQuery(f: ActivityFilter): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.date) p.set("d", f.date);
  if (f.account) p.set("a", f.account);
  if (f.category) p.set("c", f.category);
  if (f.page > 1) p.set("p", String(f.page));
  const text = p.toString();
  return text ? `?${text}` : "";
}

const shiftDay = (d: IsoDate, days: number): IsoDate => new Date(Date.parse(d) + days * 86_400_000).toISOString().slice(0, 10) as IsoDate;

export function dateRange(date: string, today: IsoDate, paydays: { first: number; second: number }): DateRange | null {
  if (date === "this-cutoff" || date === "last-cutoff") {
    const settings = cutoffSettingsFromPaydays(paydays.first, paydays.second);
    const now = periodOf(today, settings);
    const period = date === "this-cutoff" ? now : periodOf(shiftDay(now.start, -1), settings);
    return { from: period.start, to: period.end };
  }
  if (date === "this-month" || date === "last-month") {
    const month = addMonths(monthOf(today), date === "this-month" ? 0 : -1);
    return { from: makeDate(month, 1), to: makeDate(month, 31) };
  }
  return customRange(date);
}

/** Both days whole, in Philippine time. */
export const manilaBounds = (r: DateRange) => ({ gte: `${r.from}T00:00:00+08:00`, lt: `${shiftDay(r.to, 1)}T00:00:00+08:00` });

/** Typed text as an `ilike` value inside quotes: characters that would act as syntax or wildcards match any one character. */
export const likeText = (q: string): string => `*${q.trim().replace(/[\\"*%]/g, "_")}*`;

/** Loan and "others" items whose person matches the search. `tags` read "Lent to Sam" or "Paid back by Sam". */
export function personIds(q: string, tags: ReadonlyMap<string, string>, owners: ReadonlyMap<string, string>): string[] {
  const text = q.trim().toLowerCase();
  const names = [...[...tags].map(([id, tag]) => [id, tag.replace(/^(Lent to|Paid back by) /, "")] as const), ...owners];
  return [...new Set(names.filter(([, name]) => name.toLowerCase().includes(text)).map(([id]) => id))];
}

/** Whether these two show as one transfer row. */
export const onePair = (a: Mergeable, b: Mergeable): boolean => mergeTransfers([a, b]).length === 1;

/** One page of rows (a transfer's two sides are one row): the ids in it, how many rows there are in all, and the page given, never past the last. */
export function pageOfRows(matched: readonly Mergeable[], wanted: number): { ids: string[]; total: number; page: number } {
  const merged = mergeTransfers(matched);
  const page = Math.min(wanted, Math.max(1, Math.ceil(merged.length / PAGE_ROWS)));
  return { ids: merged.slice((page - 1) * PAGE_ROWS, page * PAGE_ROWS).flatMap((r) => (r.into ? [r.t.id, r.into.id] : [r.t.id])), total: merged.length, page };
}

/** Money out per Manila day, in centavos. A move between your own accounts is not spending. */
export function dayTotals(rows: readonly { occurredAt: string; amount: number; kind: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (r.amount >= 0 || r.kind === "transfer") continue;
    const day = manilaDate(r.occurredAt);
    out[day] = (out[day] ?? 0) - r.amount;
  }
  return out;
}

const withYear = (d: IsoDate, today: IsoDate, text: string) => (d.slice(0, 4) === today.slice(0, 4) ? text : `${text} ${d.slice(0, 4)}`);

/** "Today", "Yesterday", "Sun 6 Dec" (with the year when it is not this one). */
export function dayName(d: IsoDate, today: IsoDate): string {
  const name = relativeDay(d, today);
  return name === "Today" || name === "Yesterday" ? name : withYear(d, today, name);
}

/** What the date filter is set to, in words. */
export function dateName(date: string, today: IsoDate): string {
  const preset = DATE_PRESETS.find((p) => p.value === date);
  if (preset) return preset.label;
  const r = customRange(date);
  if (!r) return "Any date";
  const label = (d: IsoDate) => withYear(d, today, shortDate(d));
  return r.from === r.to ? label(r.from) : `${label(r.from)} – ${label(r.to)}`;
}

export type Filing = "spend" | "income" | "refund" | "lent" | "payback" | "others" | "transfer";

/** The words around the amount on the sheet's button: "Confirm ", then " to Wants". */
export function confirmWords(how: Filing, name: string | null): [string, string] {
  if (how === "transfer") return ["Confirm transfer of ", name ? ` to ${name}` : ""];
  const to = { spend: "to", income: "income in", refund: "refund to", lent: "lent to", payback: "payback from", others: "sent to" }[how];
  return ["Confirm ", name ? ` ${to} ${name}` : how === "refund" ? " refund" : ""];
}

/** The disabled button says what is still missing. */
export function blockedWords(s: { toOthers: boolean; lending: boolean; payingBack: boolean; noCategory: boolean }): string {
  if (s.toOthers) return "Say whose account and what it is";
  if (s.lending) return "Say who you are lending to";
  if (s.payingBack) return "More than is still owed";
  return s.noCategory ? "Pick a category to confirm" : "Waiting for the other side of a transfer";
}
