import { isoDate, makeDate, addMonths, daysInMonth, monthOf, monthParts, parts, type IsoDate, type YearMonth } from "@/lib/domain/dates";
import { manilaDate } from "@/lib/now/summary";

/**
 * A card's billing periods. A period ends on the statement day (that day included) and starts the day after the one before.
 * Amounts are centavos. A card's balance is stored as a position, so what you owe is the balance turned around.
 */
export interface CardAnchor { asOf: string; amount: number }
export interface CardTxn { occurredAt: string; amount: number; kind: string; status: string }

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
}

const dayIn = (month: YearMonth, day: number): IsoDate => {
  const { year, month: m } = monthParts(month);
  return makeDate(month, Math.min(day, daysInMonth(year, m)));
};

const nextDay = (d: IsoDate): IsoDate => isoDate(new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
export const daysBetween = (from: IsoDate, to: IsoDate): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The first due day after a statement. */
export function dueAfter(statement: IsoDate, dueDay: number): IsoDate {
  const same = dayIn(monthOf(statement), dueDay);
  return same > statement ? same : dayIn(addMonths(monthOf(statement), 1), dueDay);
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
    const paid = i === 0 ? inside.paid : cardTotals(txns, nextDay(end), dayIn(addMonths(month, 1), statementDay)).paid;
    out.push({ start, end, dueOn: dueDay === null ? null : dueAfter(end, dueDay), open: i === 0, spent: inside.spent, paid, statement, remaining: i === 0 ? owedNow : Math.max(0, statement - paid) });
  }
  return out;
}
