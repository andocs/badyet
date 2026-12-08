import { describe, expect, it } from "vitest";
import { isoDate } from "@/lib/domain/dates";
import { cardPeriods, dueAfter } from "./billing";
import { parseCardSettings } from "./save";

const txn = (day: string, amount: number, kind = "expense", status = "confirmed") => ({ occurredAt: `${day}T12:00:00+08:00`, amount, kind, status });
const base = {
  today: isoDate("2026-12-08"),
  statementDay: 20,
  dueDay: 10,
  anchors: [{ asOf: "2026-10-01T00:00:00+08:00", amount: 0 }],
};

describe("billing periods", () => {
  const txns = [
    txn("2026-11-05", -500_000), // in the Oct 21 - Nov 20 period
    txn("2026-11-20", -100_000), // statement day itself still belongs to it
    txn("2026-11-21", -200_000), // next period
    txn("2026-12-01", 400_000, "transfer"), // payment toward the Nov 20 statement
    txn("2026-12-02", 50_000, "expense"), // refund
    txn("2026-12-03", -999_999, "expense", "pending"),
  ];
  const periods = cardPeriods({ ...base, txns, owedNow: 350_000 });

  it("runs from the day after one statement to the next", () => {
    expect(periods[0]).toMatchObject({ start: "2026-11-21", end: "2026-12-20", dueOn: "2027-01-10", open: true });
    expect(periods[1]).toMatchObject({ start: "2026-10-21", end: "2026-11-20", dueOn: "2026-12-10", open: false });
  });
  it("shows what the running period was charged, less refunds, and what was paid in it", () => {
    expect(periods[0]).toMatchObject({ spent: 150_000, paid: 400_000, remaining: 350_000 });
  });
  it("shows a closed statement, what was paid toward it and what is left", () => {
    expect(periods[1]).toMatchObject({ spent: 600_000, statement: 600_000, paid: 400_000, remaining: 200_000 });
  });
  it("stops at the first thing recorded on the card", () => {
    expect(periods.at(-1)!.end >= "2026-10-01").toBe(true);
    expect(periods).toHaveLength(3);
  });
  it("clamps a statement day to short months and finds the due day after it", () => {
    const feb = cardPeriods({ today: isoDate("2027-02-10"), statementDay: 31, dueDay: null, anchors: [], txns: [], owedNow: 0 });
    expect(feb[0]).toMatchObject({ start: "2027-02-01", end: "2027-02-28", dueOn: null });
    expect(dueAfter(isoDate("2026-12-05"), 25)).toBe("2026-12-25");
  });
});

describe("card settings", () => {
  it("keeps empty fields empty and refuses nonsense", () => {
    expect(parseCardSettings({})).toMatchObject({ ok: true, value: { credit_limit: null, statement_day: null, warn_pct: null } });
    expect(parseCardSettings({ creditLimit: "50,000", statementDay: "20", warnPct: "80" })).toMatchObject({ value: { credit_limit: 5_000_000, statement_day: 20, warn_pct: 80 } });
    const wrong: Record<string, string>[] = [{ statementDay: "32" }, { warnPct: "0" }, { spendTarget: "x" }, { targetSince: "soon" }];
    for (const bad of wrong) expect(parseCardSettings(bad)).toHaveProperty("ok", false);
  });
});
