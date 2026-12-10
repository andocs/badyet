import { describe, expect, it } from "vitest";
import { isoDate } from "@/lib/domain/dates";
import { cardCharges, cardPeriods, cycleInfo, dueAfter, ordinal, payProgress } from "./billing";
import { parseCardSettings, saveCardSettings, type CardSettings } from "./save";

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
    expect(periods[0]).toMatchObject({ start: "2026-11-21", end: "2026-12-20", dueOn: "2027-01-11", open: true });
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
    expect(dueAfter(isoDate("2026-12-05"), 25)).toBe("2026-12-28");
  });
});

describe("payments and charges", () => {
  const pay = (day: string, amount: number, from: string) => ({ ...txn(day, amount, "transfer"), from });
  const buy = (day: string, amount: number, category: string | null) => ({ ...txn(day, amount), category });
  const txns = [pay("2026-12-05", 50_000, "Bank"), pay("2026-11-25", 300_000, "Bank"), pay("2026-12-01", 150_000, "Wallet"), buy("2026-11-05", -1_400_000, "Groceries")];
  const [, statement] = cardPeriods({ ...base, txns, owedNow: 900_000 });

  it("lists every payment toward a statement, oldest first, with where it came from", () => {
    expect(statement!.payments).toEqual([
      { on: "2026-11-25", amount: 300_000, from: "Bank" },
      { on: "2026-12-01", amount: 150_000, from: "Wallet" },
      { on: "2026-12-05", amount: 50_000, from: "Bank" },
    ]);
    expect(statement).toMatchObject({ statement: 1_400_000, paid: 500_000, remaining: 900_000 });
  });
  it("draws one bar segment per payment, never past the end", () => {
    const { percent, segments } = payProgress(statement!);
    expect(percent).toBe(35);
    expect(segments).toHaveLength(3);
    expect(segments[0]).toBeCloseTo(21.4, 1);
    expect(payProgress({ ...statement!, statement: 200_000 }).segments.reduce((a, b) => a + b, 0)).toBe(100);
    expect(payProgress({ ...statement!, statement: 0 })).toEqual({ percent: 0, segments: [] });
  });
  it("groups charges by category, with the small ones and the unnamed as Other", () => {
    const charges = cardCharges(
      [buy("2026-11-01", -500, "A"), buy("2026-11-02", -400, "B"), buy("2026-11-03", -300, "C"), buy("2026-11-04", -200, "D"), buy("2026-11-05", -100, null), buy("2026-11-06", 100, "A")],
      isoDate("2026-11-01"),
      isoDate("2026-11-30"),
    );
    expect(charges).toEqual({ count: 5, slices: [{ name: "A", amount: 400 }, { name: "B", amount: 400 }, { name: "C", amount: 300 }, { name: "Other", amount: 300 }] });
  });
  it("works out the days to pay for the cycle strip", () => {
    expect(cycleInfo(isoDate("2026-12-08"), 20, 10)).toEqual({ toPay: 22, longest: 52 });
    expect([1, 2, 3, 11, 22, 31].map(ordinal)).toEqual(["1st", "2nd", "3rd", "11th", "22nd", "31st"]);
  });
});

describe("saving before the migrations", () => {
  const settings: CardSettings = { credit_limit: 1, statement_day: 20, due_day: 10, warn_pct: null, spend_target: null, spend_target_since: null, remind_due: true, warn_on: true };
  // A database where any update naming one of these columns fails.
  const without = (...missing: string[]) => ({
    from: () => ({ update: (v: object) => ({ eq: () => ({ eq: async () => ({ error: Object.keys(v).some((k) => missing.includes(k)) ? { message: "no column" } : null }) }) }) }),
  }) as never;

  it("is fine while the new columns are left at their defaults, and says so when they are not", async () => {
    const old = without("warn_pct", "remind_due");
    expect(await saveCardSettings(old, "c", settings)).toEqual({ ok: true });
    expect(await saveCardSettings(old, "c", { ...settings, warn_on: false })).toHaveProperty("error");
    expect(await saveCardSettings(old, "c", { ...settings, warn_pct: 70 })).toHaveProperty("error");
  });
});

describe("card settings", () => {
  it("reads the switches, and needs an amount for a target that is on", () => {
    expect(parseCardSettings({})).toMatchObject({ value: { remind_due: true, warn_on: true } });
    expect(parseCardSettings({ remindDue: "0", warnOn: "0" })).toMatchObject({ value: { remind_due: false, warn_on: false } });
    expect(parseCardSettings({ targetOn: "1" })).toHaveProperty("ok", false);
  });
  it("keeps empty fields empty and refuses nonsense", () => {
    expect(parseCardSettings({})).toMatchObject({ ok: true, value: { credit_limit: null, statement_day: null, warn_pct: null } });
    expect(parseCardSettings({ creditLimit: "50,000", statementDay: "20", warnPct: "80" })).toMatchObject({ value: { credit_limit: 5_000_000, statement_day: 20, warn_pct: 80 } });
    const wrong: Record<string, string>[] = [{ statementDay: "32" }, { warnPct: "0" }, { spendTarget: "x" }, { targetSince: "soon" }];
    for (const bad of wrong) expect(parseCardSettings(bad)).toHaveProperty("ok", false);
  });
});
