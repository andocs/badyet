import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { isoDate, type YearMonth } from "@/lib/domain/dates";
import { donutArcs, firstMonth, gridStep, historyView, loadHistory, shortAmount, type HistoryData, type SpendRow } from "./months";

let n = 0;
const row = (date: string, amount: number, over: Partial<SpendRow> = {}): SpendRow => ({ id: `t${n++}`, date: isoDate(date), amount, categoryId: "food", accountId: "bank", merchant: null, ...over });
const data = (rows: SpendRow[]): HistoryData => ({ today: isoDate("2026-12-08"), rows: [...rows].sort((a, b) => a.date.localeCompare(b.date)), categories: { food: "Food" }, accounts: { bank: "Bank", wallet: "Wallet" } });
const month = (m: string) => m as YearMonth;

describe("history view", () => {
  const d = data([
    row("2026-10-05", -5_000),
    row("2026-11-02", -40_000),
    row("2026-11-20", -99_000), // after the 8th: not in "by this day"
    row("2026-12-02", -30_000, { merchant: "Food app" }),
    row("2026-12-03", 10_000, { merchant: "food app " }), // a refund
    row("2026-12-04", -50_000, { categoryId: null, accountId: "wallet", merchant: "Shop" }),
    row("2026-12-30", -1_000), // dated ahead
  ]);
  const v = historyView(d, month("2026-12"), 1);

  it("totals the month less refunds, with per day and purchase count", () => {
    expect([v.total, v.perDay, v.count]).toEqual([70_000, 8_750, 2]);
    expect(v.heading).toBe("Spent in December so far");
  });
  it("compares with the previous month up to the same day", () => {
    expect([v.change, v.versus]).toEqual([30_000, "Nov by this day"]);
  });
  it("compares whole months once the month is over", () => {
    const past = historyView(d, month("2026-11"), 1);
    expect([past.total, past.change, past.versus, past.perDay]).toEqual([139_000, 134_000, "Oct", 4_633]);
  });
  it("covers a longer range and skips a comparison with no records", () => {
    const three = historyView(d, month("2026-12"), 3);
    expect([three.total, three.change, three.label]).toEqual([214_000, null, "Oct to Dec 2026"]);
    expect(historyView(d, month("2026-12"), 12).label).toBe("Jan to Dec 2026");
  });
  it("splits by category and account, keeping the rows for each", () => {
    expect(v.categories.map((s) => [s.name, s.amount])).toEqual([["No category", 50_000], ["Food", 20_000]]);
    expect(v.categories[1]!.rows.map((r) => r.amount)).toEqual([10_000, -30_000]);
    expect(v.accounts.map((s) => [s.name, s.amount, s.color])).toEqual([["Wallet", 50_000, "#4A7FE8"], ["Bank", 20_000, "#C08A12"]]);
  });
  it("lists top places, ignoring case and unnamed purchases", () => {
    expect(v.places).toEqual([{ name: "Shop", count: 1, total: 50_000 }, { name: "food app", count: 1, total: 20_000 }]);
  });
  it("gives six months of bars ending with the chosen one", () => {
    expect(v.bars.map((b) => b.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(v.bars.slice(3).map((b) => b.total)).toEqual([5_000, 139_000, 70_000]);
  });
  it("runs the pace line to today against all of last month", () => {
    expect(v.pace.current).toEqual([0, 30_000, 20_000, 70_000, 70_000, 70_000, 70_000, 70_000]);
    expect([v.pace.previous.length, v.pace.previous[29], v.pace.days]).toEqual([30, 139_000, 31]);
  });
  it("keeps five slices and puts the rest in Other; a refunded-away group has none", () => {
    const many = historyView(data([...[7, 6, 5, 4, 3, 2, 1].map((x) => row("2026-12-01", -x * 100, { categoryId: `c${x}` })), row("2026-12-02", 500, { categoryId: "back" })]), month("2026-12"), 1);
    expect(many.categories.map((s) => s.name)).toHaveLength(6);
    expect(many.categories[5]).toMatchObject({ name: "Other", amount: 300, color: "#64748B" });
    expect(many.categories[5]!.rows).toHaveLength(2);
    expect(many.categoryCount).toBe(7);
  });
  it("is all zero with nothing recorded", () => {
    const empty = historyView(data([]), month("2026-12"), 1);
    expect([empty.total, empty.count, empty.change, empty.categories.length]).toEqual([0, 0, null, 0]);
    expect(firstMonth(data([]))).toBe("2026-12");
  });
});

describe("chart helpers", () => {
  it("leaves 2px between slices and none around a single one", () => {
    const slice = (key: string, amount: number) => ({ key, name: key, amount, color: "#000", rows: [] });
    const around = 2 * Math.PI * 56;
    const [a, b] = donutArcs([slice("a", 3), slice("b", 1)], 56);
    expect(a!.length).toBeCloseTo(around * 0.75 - 2);
    expect(b!.offset).toBeCloseTo(around * 0.75);
    expect(donutArcs([slice("a", 3)], 56)[0]!.length).toBeCloseTo(around);
  });
  it("shortens amounts and picks round gridlines", () => {
    expect([shortAmount(1_220_000), shortAmount(90_000), shortAmount(3_000_000)]).toEqual(["12.2k", "900", "30k"]);
    expect(gridStep(2_860_000)).toBe(1_000_000);
    expect(gridStep(0)).toBe(10_000);
  });
});

describe("loading", () => {
  it("pages past 1000 rows and asks for confirmed expenses only", async () => {
    const filters: string[] = [];
    const all = Array.from({ length: 1_500 }, (_, i) => ({ id: `${i}`, occurred_at: "2026-12-01T20:00:00Z", amount: -100, category_id: null, account_id: "bank", merchant: null }));
    const table = (name: string) => {
      const q = {
        select: () => (name === "transactions" ? q : Promise.resolve({ data: [{ id: "bank", name: "Bank" }], error: null })),
        eq: (k: string, v: string) => (filters.push(`${k}=${v}`), q),
        order: () => q,
        range: (from: number, to: number) => Promise.resolve({ data: all.slice(from, to + 1), error: null }),
      };
      return q;
    };
    const loaded = await loadHistory({ from: table } as unknown as SupabaseClient, isoDate("2026-12-08"));
    expect(loaded.rows).toHaveLength(1_500);
    expect(loaded.rows[0]!.date).toBe("2026-12-02"); // Manila day
    expect(loaded.accounts).toEqual({ bank: "Bank" });
    expect([...new Set(filters)]).toEqual(["kind=expense", "status=confirmed"]);
  });
});
