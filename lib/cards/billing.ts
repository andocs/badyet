import { isoDate, makeDate, addMonths, daysInMonth, monthOf, monthParts, parts, type IsoDate, type YearMonth } from "@/lib/domain/dates";
import { activeHolidays, laterWorkingDay } from "@/lib/domain/holidays";
import { manilaDate } from "@/lib/now/summary";

/**
 * A card's billing periods. A period ends on the statement day (that day included) and starts the day after the one before.
 * Amounts are centavos. A card's balance is stored as a position, so what you owe is the balance turned around.
 */
export interface CardAnchor { asOf: string; amount: number }
export interface CardTxn {
  occurredAt: string;
  amount: number;
  kind: string;
  status: string;
  /** The category's name, for charges. */
  category?: string | null;
  /** The account a payment came from (the other side of the transfer). */
  from?: string | null;
}

export interface CardPayment { on: IsoDate; amount: number; from: string | null }
export interface CardCharges {
  /** How many purchases (refunds are not counted). */
  count: number;
  /** Biggest first, at most four, with "Other" last. */
  slices: { name: string; amount: number }[];
}

export interface BillingPeriod {
  start: IsoDate;
  /** The statement day. */
  end: IsoDate;
  dueOn: IsoDate | null;
  /** true for the period still running: no statement yet. */
  open: boolean;
  /** Charged to the card in the period, less refunds. */
  spent: number;
  /** Open period: paid during it. Closed: paid toward its statement, from the day after it to the next statement day. */
  paid: number;
  /** Closed: the statement total. Open: what you owe now. */
  statement: number;
  /** What is still to pay: of the statement, or (open) of everything owed. */
  remaining: number;
  /** The payments that make up `paid`, oldest first. */
  payments: CardPayment[];
  /** What `spent` was charged on. */
  charges: CardCharges;
}

const dayIn = (month: YearMonth, day: number): IsoDate => {
  const { year, month: m } = monthParts(month);
  return makeDate(month, Math.min(day, daysInMonth(year, m)));
};

const nextDay = (d: IsoDate): IsoDate => isoDate(new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
export const daysBetween = (from: IsoDate, to: IsoDate): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The first due day after a statement. */
export function dueAfter(statement: IsoDate, dueDay: number, holidays: ReadonlySet<string> = activeHolidays()): IsoDate {
  const same = dayIn(monthOf(statement), dueDay);
  const nominal = same > statement ? same : dayIn(addMonths(monthOf(statement), 1), dueDay);
  // A due date on a weekend or holiday moves later, to the next working day.
  return laterWorkingDay(nominal, holidays) as IsoDate;
}

/** The month whose statement day closes the period today is in. */
function openMonth(today: IsoDate, statementDay: number): YearMonth {
  const month = monthOf(today);
  return parts(today).day <= parts(dayIn(month, statementDay)).day ? month : addMonths(month, 1);
}

/** A payment: money into the card that is not a refund of a purchase. */
const isPayment = (t: CardTxn) => t.amount > 0 && t.kind !== "expense";

/** The balance (position) at the end of a day, worked from the nearest balance you entered. */
function balanceAt(anchors: readonly CardAnchor[], txns: readonly CardTxn[], day: IsoDate): number {
  const at = Date.parse(`${day}T23:59:59.999+08:00`);
  const sorted = [...anchors].sort((a, b) => Date.parse(a.asOf) - Date.parse(b.asOf));
  const before = sorted.filter((a) => Date.parse(a.asOf) <= at).pop();
  const anchor = before ?? sorted[0];
  const between = (from: number, to: number) => txns.filter((t) => t.status === "confirmed" && Date.parse(t.occurredAt) > from && Date.parse(t.occurredAt) <= to).reduce((s, t) => s + t.amount, 0);
  if (!anchor) return between(Number.NEGATIVE_INFINITY, at);
  const when = Date.parse(anchor.asOf);
  return before ? anchor.amount + between(when, at) : anchor.amount - between(at, when);
}

/** Charges (less refunds) and payments confirmed from one day to another, both included. */
export function cardTotals(txns: readonly CardTxn[], from: IsoDate, to: IsoDate): { spent: number; paid: number } {
  let spent = 0;
  let paid = 0;
  for (const t of txns) {
    if (t.status !== "confirmed") continue;
    const day = manilaDate(t.occurredAt);
    if (day < from || day > to) continue;
    if (isPayment(t)) paid += t.amount;
    else spent -= t.amount;
  }
  return { spent, paid };
}

const within = (txns: readonly CardTxn[], from: IsoDate, to: IsoDate) =>
  txns.filter((t) => t.status === "confirmed" && manilaDate(t.occurredAt) >= from && manilaDate(t.occurredAt) <= to);

/** Every payment confirmed from one day to another, oldest first. */
export function cardPayments(txns: readonly CardTxn[], from: IsoDate, to: IsoDate): CardPayment[] {
  return within(txns, from, to)
    .filter(isPayment)
    .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt))
    .map((t) => ({ on: manilaDate(t.occurredAt), amount: t.amount, from: t.from ?? null }));
}

const OTHER = "Other";

/** Charges by category (refunds taken off their category). */
export function cardCharges(txns: readonly CardTxn[], from: IsoDate, to: IsoDate): CardCharges {
  const rows = within(txns, from, to).filter((t) => !isPayment(t));
  const by = new Map<string, number>();
  for (const t of rows) by.set(t.category ?? OTHER, (by.get(t.category ?? OTHER) ?? 0) - t.amount);
  const named = [...by].filter(([name, amount]) => name !== OTHER && amount > 0).sort((a, b) => b[1] - a[1]);
  const keep = named.length + (by.has(OTHER) ? 1 : 0) <= 4 ? named.length : 3;
  const rest = named.slice(keep).reduce((s, [, amount]) => s + amount, by.get(OTHER) ?? 0);
  const slices = named.slice(0, keep).map(([name, amount]) => ({ name, amount }));
  if (rest > 0) slices.push({ name: OTHER, amount: rest });
  return { count: rows.filter((t) => t.amount < 0).length, slices };
}

/** The share paid (0 to 100) and one bar width per payment. The running period is measured against what was paid plus what is owed. */
export function payProgress(p: BillingPeriod): { percent: number; segments: number[] } {
  const base = p.open ? p.paid + p.remaining : p.statement;
  if (base <= 0) return { percent: 0, segments: [] };
  let used = 0;
  const segments = p.payments.map((x) => {
    const width = Math.min(100 - used, (x.amount * 100) / base);
    used += width;
    return width;
  });
  return { percent: Math.min(100, Math.floor((p.paid * 100) / base)), segments };
}

export const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;

/** For the cycle strip: days to pay the statement that closes the running period, and the longest a purchase can wait. */
export function cycleInfo(today: IsoDate, statementDay: number, dueDay: number): { toPay: number; longest: number } {
  const month = openMonth(today, statementDay);
  const end = dayIn(month, statementDay);
  const toPay = daysBetween(end, dueAfter(end, dueDay));
  return { toPay, longest: daysBetween(dayIn(addMonths(month, -1), statementDay), end) + toPay };
}

/** The running period first, then earlier ones back to the first thing recorded on the card (at most `count`). */
export function cardPeriods({ today, statementDay, dueDay, anchors, txns, owedNow, count = 6 }: {
  today: IsoDate;
  statementDay: number;
  dueDay: number | null;
  anchors: readonly CardAnchor[];
  txns: readonly CardTxn[];
  owedNow: number;
  count?: number;
}): BillingPeriod[] {
  const first = [...anchors.map((a) => a.asOf), ...txns.map((t) => t.occurredAt)].map((x) => manilaDate(x)).sort()[0] ?? today;
  const open = openMonth(today, statementDay);
  const out: BillingPeriod[] = [];
  for (let i = 0; i < count; i += 1) {
    const month = addMonths(open, -i);
    const end = dayIn(month, statementDay);
    const start = nextDay(dayIn(addMonths(month, -1), statementDay));
    if (i > 0 && end < first) break;
    const inside = cardTotals(txns, start, end);
    const statement = i === 0 ? owedNow : Math.max(0, -balanceAt(anchors, txns, end));
    const payments = i === 0 ? cardPayments(txns, start, end) : cardPayments(txns, nextDay(end), dayIn(addMonths(month, 1), statementDay));
    const paid = payments.reduce((s, x) => s + x.amount, 0);
    out.push({ start, end, dueOn: dueDay === null ? null : dueAfter(end, dueDay), open: i === 0, spent: inside.spent, paid, statement, remaining: i === 0 ? owedNow : Math.max(0, statement - paid), payments, charges: cardCharges(txns, start, end) });
  }
  return out;
}

const PERIOD_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** What "Pay in full" means: what is left of the last statement, otherwise everything owed (`month` is then null). */
export function cardDue(periods: readonly BillingPeriod[], owed: number): { amount: number; end: IsoDate | null; month: string | null } {
  const last = periods[1];
  if (last && last.remaining > 0) return { amount: last.remaining, end: last.end, month: PERIOD_MONTHS[Number(last.end.slice(5, 7)) - 1]! };
  return { amount: Math.max(0, owed), end: null, month: null };
}

/** The months the billing picker offers: the running one, and every earlier one that has a statement, a payment or a charge. */
export function periodOptions(periods: readonly BillingPeriod[]): { value: string; label: string }[] {
  return periods
    .map((p, i) => ({ p, i }))
    .filter(({ p, i }) => i === 0 || p.statement > 0 || p.payments.length > 0 || p.charges.count > 0)
    .map(({ p, i }) => ({ value: p.end as string, label: `${PERIOD_MONTHS[Number(p.end.slice(5, 7)) - 1]} ${p.end.slice(0, 4)}${i === 0 ? " · running" : " statement"}` }));
}
