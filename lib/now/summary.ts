import { monthOf, nextPayday as paydayAfter, periodOf, type IsoDate, type Period } from "@/lib/domain/dates";
import { atLeastZero, sub, sum, ZERO, type Money } from "@/lib/domain/money";
import { dailySafeToSpend, type BudgetMonth } from "@/lib/engine/budget";
import { cutoffSettingsFromPaydays, datesIn, isoWeekday } from "@/lib/engine/months";
import type { BudgetLine, PayCutoff } from "@/lib/engine/types";

const shiftDay = (date: IsoDate, days: number): IsoDate => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10) as IsoDate;

export interface NowLine extends BudgetLine {
  categoryId: string;
  /** Destination account, when the line is a bill or transfer. */
  accountId: string | null;
}

export interface NowCategory {
  id: string;
  name: string;
  color: string | null;
  /** The category's group feeds the savings pool, so it is not an envelope on Now. */
  feedsSavings: boolean;
  /** The name of the category's group ("Essentials", "Wants", ...). */
  groupName?: string | null;
}

export interface NowTxn {
  id: string;
  /** ISO timestamp. */
  occurredAt: string;
  /** Negative = money out. */
  amount: Money;
  merchant: string | null;
  categoryId: string | null;
  budgetLineId: string | null;
  accountName: string;
  kind: "expense" | "income" | "transfer";
  status: "pending" | "confirmed" | "ignored";
}

export interface NowInput {
  today: IsoDate;
  paydays: { first: number; second: number };
  officeDays: readonly number[];
  /** Pesos added on a usual office day. */
  officeDayAmount: Money;
  budget: BudgetMonth;
  lines: readonly NowLine[];
  categories: readonly NowCategory[];
  /** Transactions dated inside the cutoff, any status. */
  txns: readonly NowTxn[];
  /** Pool money moved to Wants this cutoff, and Wants money taken for overspent office days. */
  movedToWants?: Money;
  takenFromWants?: Money;
  /** Money lent or sent out of Wants (lineId null) or a budget line this cutoff: negative = out, positive = paid back. */
  draws?: readonly { lineId: string | null; amount: number }[];
}

export interface Envelope {
  categoryId: string;
  name: string;
  color: string;
  plan: Money;
  spent: Money;
  left: Money;
  /** What the plan allows by today (plan x days elapsed / days). */
  pace: Money;
  /** spent minus pace: positive = over pace. */
  overPace: Money;
  txns: NowTxn[];
  /** Wants only: what each of its categories took, biggest first. */
  parts?: { categoryId: string; name: string; spent: Money }[];
}

/** The Wants row of Planned vs spent is not a category, so it has an id of its own (shaped like one, so a saved choice can name it). */
export const WANTS_ENVELOPE_ID = "00000000-0000-4000-8000-000000000001";

export interface Bill {
  lineId: string;
  name: string;
  amount: Money;
  sent: boolean;
  /** The account the line goes to. */
  accountId: string;
  /** The confirmed payment that marks it sent this cutoff (the first one), for Undo. */
  txnId: string | null;
}

export interface NowView {
  period: Period;
  cutoff: PayCutoff;
  daysTotal: number;
  /** Days elapsed including today. */
  dayNumber: number;
  /** Days left including today. */
  daysLeft: number;
  nextPayday: IsoDate;
  /** What the daily lines allow for the cutoff, and what is spent against them. */
  pool: Money;
  /** The part of `pool` that office days moved to Wants, net of what they took back. */
  movedIn: Money;
  spent: Money;
  left: Money;
  /** Safe to spend per day from today, without the office-day amount. */
  perDay: Money;
  /** Today's amount: perDay, plus the office-day amount on a usual office day. */
  today: Money;
  isUsualOfficeDay: boolean;
  /** The next usual office day after today in this cutoff, and its amount. */
  nextOffice: { date: IsoDate; amount: Money } | null;
  /** Spent by now against what the plan pace allows by now. */
  pace: Money;
  overPace: Money;
  /** Cumulative spend at the end of each day 0..dayNumber (index 0 is the cutoff's start). */
  cumulative: Money[];
  envelopes: Envelope[];
  bills: Bill[];
  billsTotalSent: Money;
  recent: NowTxn[];
  pendingCount: number;
}

/** The calendar date, in Asia/Manila, of an ISO timestamp. */
export function manilaDate(iso: string): IsoDate {
  return new Date(Date.parse(iso) + 8 * 3_600_000).toISOString().slice(0, 10) as IsoDate;
}

const PALETTE = ["var(--accent)", "var(--blue)", "var(--gold)", "var(--violet)", "var(--teal)", "var(--pink)"];
const daysBetween = (a: IsoDate, b: IsoDate): number => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** The cutoff that today falls in, plus its month's budget month key (the month the period starts in). */
export function currentCutoff(today: IsoDate, paydays: { first: number; second: number }): { period: Period; cutoff: PayCutoff; budgetMonth: ReturnType<typeof monthOf> } {
  const period = periodOf(today, cutoffSettingsFromPaydays(paydays.first, paydays.second));
  return { period, cutoff: period.which === 1 ? "first" : "second", budgetMonth: monthOf(period.start) };
}

export function buildNowView(input: NowInput): NowView {
  const { today, budget } = input;
  const { period, cutoff } = currentCutoff(today, input.paydays);
  const days = datesIn(period);
  const daysTotal = days.length;
  const dayNumber = Math.min(daysTotal, Math.max(1, daysBetween(period.start, today) + 1));
  const daysLeft = daysTotal - dayNumber + 1;
  // The first payday after this cutoff began, already moved off weekends and holidays.
  const nextPayday = paydayAfter(shiftDay(period.start, 1), cutoffSettingsFromPaydays(input.paydays.first, input.paydays.second)).date;

  const lineById = new Map(input.lines.map((l) => [l.id, l]));
  const catById = new Map(input.categories.map((c) => [c.id, c]));
  const amountIn = (lineId: string): Money => budget.lines.find((l) => l.lineId === lineId)?.[cutoff] ?? ZERO;

  // Money out, confirmed, by category. Pending rows are shown but do not count until confirmed.
  const spendTxns = input.txns.filter((t) => t.kind === "expense" && t.status === "confirmed");
  const dailyCategories = new Set(input.lines.filter((l) => l.countsToDaily && l.kind === "normal").map((l) => l.categoryId));
  const dailySpend = spendTxns.filter((t) => t.categoryId !== null && dailyCategories.has(t.categoryId));

  // What there is for daily spending this cutoff: the daily lines, plus office-day money moved to Wants, less what overspent office
  // days took from it. The hero's "left of", pace and chart all use it, so they agree with the amount per day.
  // Lent money leaves the line it was taken from until it is paid back. A "whatever is left" line is Wants.
  const isWantsDraw = (d: { lineId: string | null }) => d.lineId === null || lineById.get(d.lineId)?.rule === "rest";
  const wantsDraw = (input.draws ?? []).filter(isWantsDraw).reduce((t, d) => t + d.amount, 0);
  const lineDraws = (input.draws ?? []).filter((d) => !isWantsDraw(d)).flatMap((d) => {
    const line = lineById.get(d.lineId!);
    return line ? [{ line, amount: d.amount }] : [];
  });
  const dailyDraw = lineDraws.filter((d) => d.line.countsToDaily && d.line.kind === "normal").reduce((t, d) => t + d.amount, 0);
  const dailyLines = atLeastZero((budget.dailyPool[cutoff] + dailyDraw) as Money);
  const movedIn = ((input.movedToWants ?? ZERO) - (input.takenFromWants ?? ZERO)) as Money;
  const pool = atLeastZero((dailyLines + movedIn) as Money);
  const spent = sum(dailySpend.map((t) => (-t.amount) as Money));
  const perDay = dailySafeToSpend({ dailyPool: dailyLines, confirmedSpend: spent, daysLeft, movedToWants: input.movedToWants, takenFromWants: input.takenFromWants });
  const isUsualOfficeDay = input.officeDays.includes(isoWeekday(today));
  const nextOfficeDate = days.find((d) => d > today && input.officeDays.includes(isoWeekday(d)));
  const paceMoney = Number((BigInt(pool) * BigInt(dayNumber)) / BigInt(daysTotal)) as Money;

  const cumulative: Money[] = [ZERO];
  for (let d = 1; d <= dayNumber; d += 1) {
    const day = days[d - 1]!;
    cumulative.push(atLeastZero(sum(dailySpend.filter((t) => manilaDate(t.occurredAt) <= day).map((t) => (-t.amount) as Money))));
  }

  // Envelopes: one per category in a group that does not feed savings, with a planned amount this cutoff.
  const planByCategory = new Map<string, Money>();
  for (const l of budget.lines) {
    const line = lineById.get(l.lineId);
    if (!line || line.rule === "rest" || line.kind === "rto_contingency") continue;
    if (catById.get(line.categoryId)?.feedsSavings) continue;
    const amount = l[cutoff];
    if (amount > 0) planByCategory.set(line.categoryId, ((planByCategory.get(line.categoryId) ?? 0) + amount) as Money);
  }
  for (const d of lineDraws) {
    const planned = planByCategory.get(d.line.categoryId);
    if (planned !== undefined) planByCategory.set(d.line.categoryId, atLeastZero((planned + d.amount) as Money));
  }
  const envelopes: Envelope[] = [...planByCategory.entries()].map(([categoryId, plan], i) => {
    const cat = catById.get(categoryId)!;
    const catTxns = input.txns.filter((t) => t.categoryId === categoryId && t.kind === "expense" && t.status !== "ignored");
    const envSpent = sum(catTxns.filter((t) => t.status === "confirmed").map((t) => (-t.amount) as Money));
    const envPace = Number((BigInt(plan) * BigInt(dayNumber)) / BigInt(daysTotal)) as Money;
    return {
      categoryId,
      name: cat.name,
      color: cat.color ?? PALETTE[i % PALETTE.length]!,
      plan,
      spent: envSpent,
      left: sub(plan, envSpent),
      pace: envPace,
      overPace: sub(envSpent, envPace),
      txns: catTxns.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    };
  });

  // Wants: what is left after every line ("Whatever is left"), plus what office days sent to Wants and less what they took from it.
  // Spent is what you spent in the categories of the Wants group, except one with its own envelope: that money is already
  // counted there, and its plan is already out of what is left.
  const wantsIds = new Set(input.categories.filter((c) => (c.groupName ?? "").trim().toLowerCase() === "wants" && !planByCategory.has(c.id)).map((c) => c.id));
  const wantsTxns = input.txns.filter((t) => t.categoryId !== null && wantsIds.has(t.categoryId) && t.kind === "expense" && t.status !== "ignored");
  const wantsPlan = atLeastZero(sub(((budget.rest[cutoff] ?? ZERO) + (input.movedToWants ?? ZERO) + wantsDraw) as Money, input.takenFromWants ?? ZERO));
  const wantsSpent = sum(wantsTxns.filter((t) => t.status === "confirmed").map((t) => (-t.amount) as Money));
  if (wantsPlan > 0 || wantsSpent > 0) {
    const wantsPace = Number((BigInt(wantsPlan) * BigInt(dayNumber)) / BigInt(daysTotal)) as Money;
    envelopes.push({
      categoryId: WANTS_ENVELOPE_ID,
      name: "Wants",
      color: "var(--gold)",
      plan: wantsPlan,
      spent: wantsSpent,
      left: sub(wantsPlan, wantsSpent),
      pace: wantsPace,
      overPace: sub(wantsSpent, wantsPace),
      txns: wantsTxns.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
      parts: [...wantsIds]
        .map((id) => ({ categoryId: id, name: catById.get(id)!.name, spent: sum(wantsTxns.filter((t) => t.categoryId === id && t.status === "confirmed").map((t) => (-t.amount) as Money)) }))
        .filter((part) => part.spent !== 0)
        .sort((a, b) => b.spent - a.spent),
    });
  }

  const billLines = input.lines.filter((l) => l.accountId !== null && l.rule !== "rest" && amountIn(l.id) > 0);
  const paidBy = new Map<string, string>();
  for (const t of input.txns) if (t.budgetLineId !== null && t.status === "confirmed" && !paidBy.has(t.budgetLineId)) paidBy.set(t.budgetLineId, t.id);
  const bills: Bill[] = billLines.map((l) => ({ lineId: l.id, name: l.name, amount: amountIn(l.id), sent: paidBy.has(l.id), accountId: l.accountId!, txnId: paidBy.get(l.id) ?? null }));

  const recent = input.txns.filter((t) => t.status !== "ignored").sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 8);

  return {
    period,
    cutoff,
    daysTotal,
    dayNumber,
    daysLeft,
    nextPayday,
    pool,
    movedIn,
    spent,
    left: atLeastZero(sub(pool, spent)),
    perDay,
    today: isUsualOfficeDay ? ((perDay + input.officeDayAmount) as Money) : perDay,
    isUsualOfficeDay,
    nextOffice: nextOfficeDate ? { date: nextOfficeDate, amount: (perDay + input.officeDayAmount) as Money } : null,
    pace: paceMoney,
    overPace: sub(spent, paceMoney),
    cumulative,
    envelopes,
    bills,
    billsTotalSent: sum(bills.filter((b) => b.sent).map((b) => b.amount)),
    recent,
    pendingCount: input.txns.filter((t) => t.status === "pending").length,
  };
}
