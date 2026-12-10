import type { Card } from "@/lib/cards/load";
import type { CardReminder } from "@/lib/cards/reminders";
import type { IsoDate } from "@/lib/domain/dates";
import { money, type Money } from "@/lib/domain/money";
import { dueBadge } from "@/lib/lending/forms";
import { outstandingOf, type Loan } from "@/lib/lending/model";
import { ordinalCutoff, shortDate } from "./format";

export interface OfficeDayToSettle {
  date: IsoDate;
  spent: Money;
  budget: Money;
  /** budget minus spent: positive = left over, negative = overspent. */
  diff: Money;
  skipped: boolean;
}
export interface OfficeToSettle {
  days: OfficeDayToSettle[];
  /** Contingency money above its "keep up to" level, which an overspent day may take. */
  excess: Money;
}

export type Ask =
  | { type: "payday"; amount: Money; month: string; bonuses: string[]; accountId: string | null }
  | { type: "payback"; loan: Loan }
  | { type: "card-due"; cardId: string; remaining: Money }
  | { type: "card"; cardId: string }
  | ({ type: "office" } & OfficeToSettle);

export interface ReminderItem {
  key: string;
  /** What it is about, so putting one off does not hide the next one. */
  stamp: string;
  /** "warn" may pop up once a day. */
  tone: "warn" | "info";
  /** Money coming in, money to pay, something to do, a target. */
  kind: "in" | "out" | "do" | "goal";
  icon: "pay" | "back" | "card" | "office" | "target";
  date: IsoDate;
  late: boolean;
  title: string;
  sub: string;
  /** null = `pill` is shown instead of a peso figure. */
  amount: Money | null;
  pill: string;
  /** What the figure is: "to pay", "coming in". */
  word: string;
  ask: Ask;
}

export interface ReminderSources {
  today: IsoDate;
  periodStart: IsoDate;
  payday: { amount: Money; month: string; cutoff: "first" | "second"; bonuses: string[]; accountId: string | null } | null;
  loans: readonly Loan[];
  office: OfficeToSettle;
  cards: readonly Card[];
  cardReminders: readonly CardReminder[];
}

function cardItem(r: CardReminder, c: Card, today: IsoDate): ReminderItem {
  const [running, last] = c.periods;
  const base = { key: r.key, stamp: r.stamp, tone: r.tone, date: today, late: false, amount: null, pill: "", icon: "card" as const, kind: "do" as const, ask: { type: "card" as const, cardId: c.id } };
  if (r.type === "due" && last) {
    const late = !!last.dueOn && last.dueOn < today;
    return { ...base, kind: "out", date: last.dueOn ?? today, late, title: `${c.name} ${late ? "overdue" : "due"}`, sub: `${shortDate(last.end)} statement`, amount: money(last.remaining), word: "to pay", ask: { type: "card-due", cardId: c.id, remaining: money(last.remaining) } };
  }
  if (r.type === "target" && c.target !== null) {
    return { ...base, kind: "goal", icon: "target", date: !c.targetSince && running ? running.end : today, title: `${c.name} target`, sub: r.detail.replace(`${c.name} · `, "Still to charge, "), amount: money(c.target - c.towardTarget), word: "to your target" };
  }
  if (r.type === "statement" && running) {
    return { ...base, date: running.end, title: `${c.name} statement`, sub: r.title, amount: money(running.spent), word: "charged this period" };
  }
  if (r.type === "limit" && c.limit !== null) {
    return { ...base, title: `${c.name} near its limit`, sub: r.detail, pill: `${Math.floor((c.owed * 100) / c.limit)}%`, word: "of the limit used" };
  }
  return { ...base, title: `${c.name}: new period`, sub: "What you buy now has the longest time to pay", pill: "New", word: "billing period" };
}

/** Everything waiting for an answer, oldest date first. */
export function reminderItems(src: ReminderSources): ReminderItem[] {
  const { today, payday, office } = src;
  const out: ReminderItem[] = [];
  if (payday) {
    out.push({ key: "payday", stamp: src.periodStart, tone: "warn", kind: "in", icon: "pay", date: src.periodStart, late: src.periodStart < today, title: "Pay arrived?", sub: `${ordinalCutoff(payday.cutoff)} cutoff${payday.bonuses.length > 0 ? ` · with ${payday.bonuses.join(", ")}` : ""}`, amount: payday.amount, pill: "", word: "coming in", ask: { type: "payday", amount: payday.amount, month: payday.month, bonuses: payday.bonuses, accountId: payday.accountId } });
  }
  for (const loan of src.loans) {
    out.push({ key: `loan-${loan.id}`, stamp: loan.dueOn, tone: "warn", kind: "in", icon: "back", date: loan.dueOn, late: loan.dueOn < today, title: `${loan.borrower}’s payback`, sub: dueBadge(loan, today).text, amount: outstandingOf(loan), pill: "", word: "to receive", ask: { type: "payback", loan } });
  }
  if (office.days.length > 0) {
    const n = office.days.length;
    out.push({ key: "office", stamp: src.periodStart, tone: "info", kind: "do", icon: "office", date: today, late: false, title: "Office days", sub: "This cutoff", amount: null, pill: `${n} ${n === 1 ? "day" : "days"}`, word: "to settle", ask: { type: "office", ...office } });
  }
  for (const r of src.cardReminders) {
    const card = src.cards.find((c) => c.id === r.cardId);
    if (card) out.push(cardItem(r, card, today));
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** The list under date headings. Expects the items already in date order. */
export function byDate(items: readonly ReminderItem[], today: IsoDate): { date: IsoDate; note: "Overdue" | "Today" | null; items: ReminderItem[] }[] {
  const out: { date: IsoDate; items: ReminderItem[] }[] = [];
  for (const item of items) {
    const group = out.at(-1);
    if (group?.date === item.date) group.items.push(item);
    else out.push({ date: item.date, items: [item] });
  }
  return out.map((g) => ({ ...g, note: g.items.some((i) => i.late) ? "Overdue" : g.date === today ? "Today" : null }));
}
