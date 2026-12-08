import { describe, expect, it } from "vitest";
import { isoDate } from "@/lib/domain/dates";
import type { BillingPeriod } from "./billing";
import type { Card } from "./load";
import { cardReminders } from "./reminders";

const period = (over: Partial<BillingPeriod>): BillingPeriod => ({ start: isoDate("2026-11-21"), end: isoDate("2026-12-20"), dueOn: isoDate("2027-01-10"), open: true, spent: 0, paid: 0, statement: 0, remaining: 0, ...over });
const closed = (remaining: number) => period({ start: isoDate("2026-10-21"), end: isoDate("2026-11-20"), dueOn: isoDate("2026-12-10"), open: false, statement: 500_000, remaining });
const card = (over: Partial<Card> = {}): Card => ({ id: "c", name: "Card", limit: 1_000_000, statementDay: 20, dueDay: 10, warnPct: null, target: null, targetSince: null, owed: 100_000, towardTarget: 0, periods: [period({}), closed(0)], ...over });
const at = (day: string, c: Card) => cardReminders([c], isoDate(day));

describe("card reminders", () => {
  it("is quiet in the middle of a period with nothing to pay", () => {
    expect(at("2026-12-05", card())).toEqual([]);
  });
  it("asks you to pay the last statement, urgently when it is close or past", () => {
    const owing = card({ periods: [period({}), closed(200_000)] });
    expect(at("2026-12-08", owing)[0]).toMatchObject({ tone: "warn", text: expect.stringContaining("₱2,000") });
    expect(at("2026-11-25", owing)[0]!.tone).toBe("info");
    expect(at("2026-12-11", owing)[0]!.text).toContain("was due");
  });
  it("near the limit, says to hold the full payment until the statement", () => {
    const [r] = at("2026-12-05", card({ owed: 900_000 }));
    expect(r!.text).toContain("90%");
    expect(r!.text).toContain("Hold the full payment until the statement");
    expect(at("2026-12-05", card({ owed: 900_000, periods: [period({}), closed(100)] })).find((x) => x.key === "c-limit")!.text).not.toContain("Hold");
    expect(at("2026-12-05", card({ owed: 500_000, warnPct: 50 }))).toHaveLength(1);
  });
  it("mentions a coming statement and a fresh period", () => {
    expect(at("2026-12-18", card())[0]!.text).toContain("Statement in 2 days");
    expect(at("2026-11-22", card())[0]!.text).toContain("new billing period");
  });
  it("counts down a spend target until it is reached", () => {
    expect(at("2026-12-05", card({ target: 2_000_000, towardTarget: 500_000 }))[0]!.text).toContain("₱15,000");
    expect(at("2026-12-05", card({ target: 400_000, towardTarget: 500_000 }))).toEqual([]);
  });
});
