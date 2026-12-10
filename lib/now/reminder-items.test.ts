import { describe, expect, it } from "vitest";
import type { BillingPeriod } from "@/lib/cards/billing";
import type { Card } from "@/lib/cards/load";
import { cardReminders } from "@/lib/cards/reminders";
import { isoDate } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import type { Loan } from "@/lib/lending/model";
import { byDate, reminderItems, type ReminderSources } from "./reminder-items";

const today = isoDate("2026-12-09");
const period = (over: Partial<BillingPeriod>): BillingPeriod => ({ start: isoDate("2026-11-21"), end: isoDate("2026-12-20"), dueOn: isoDate("2027-01-10"), open: true, spent: 0, paid: 0, statement: 0, remaining: 0, payments: [], charges: { count: 0, slices: [] }, ...over });
const card: Card = { id: "c", name: "Card", limit: 1_000_000, statementDay: 20, dueDay: 10, warnPct: null, warnOn: true, remindDue: true, target: 2_000_000, targetSince: null, owed: 900_000, towardTarget: 500_000, periods: [period({}), period({ end: isoDate("2026-11-20"), dueOn: isoDate("2026-12-10"), remaining: 200_000 })] };
const loan: Loan = { id: "l", borrower: "Sam", amount: money(45_000), lentOn: isoDate("2026-11-30"), dueOn: isoDate("2026-12-08"), from: { kind: "none", name: null } as Loan["from"], accountId: null, accountName: null, note: null, txnId: null, events: [] };
const src = (over: Partial<ReminderSources> = {}): ReminderSources => ({ today, periodStart: today, payday: null, loans: [], office: { days: [], excess: money(0) }, cards: [], cardReminders: [], ...over });

describe("reminder items", () => {
  it("is empty when nothing waits", () => {
    expect(reminderItems(src())).toEqual([]);
  });
  it("puts pay, paybacks, office days and card reminders in date order with their colour kind", () => {
    const items = reminderItems(src({
      payday: { amount: money(2_000_000), month: "2026-12", cutoff: "first", bonuses: [], accountId: null },
      loans: [loan],
      office: { days: [{ date: isoDate("2026-12-07"), spent: money(0), budget: money(10_000), diff: money(10_000), skipped: true }], excess: money(0) },
      cards: [card],
      cardReminders: cardReminders([card], today),
    }));
    expect(items.map((i) => [i.key, i.kind, i.date])).toEqual([
      ["loan-l", "in", "2026-12-08"],
      ["payday", "in", "2026-12-09"],
      ["office", "do", "2026-12-09"],
      ["c-limit", "do", "2026-12-09"],
      ["c-due", "out", "2026-12-10"],
      ["c-target", "goal", "2026-12-20"],
    ]);
    expect(items.find((i) => i.key === "office")!.pill).toBe("1 day");
    expect(items.find((i) => i.key === "c-due")!.amount).toBe(200_000);
    expect(items.find((i) => i.key === "c-target")!.amount).toBe(1_500_000);
    expect(items.find((i) => i.key === "c-limit")!.pill).toBe("90%");
  });
  it("notes overdue and today above their date", () => {
    const groups = byDate(reminderItems(src({ loans: [loan], payday: { amount: money(1), month: "2026-12", cutoff: "first", bonuses: [], accountId: null }, cards: [card], cardReminders: cardReminders([card], today) })), today);
    expect(groups.map((g) => g.note)).toEqual(["Overdue", "Today", null, null]);
  });
});
