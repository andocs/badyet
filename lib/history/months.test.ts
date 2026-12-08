import { describe, expect, it } from "vitest";
import { isoDate } from "@/lib/domain/dates";
import { monthlySpend } from "./months";

const row = (when: string, amount: number, categoryId: string | null) => ({ occurredAt: when, amount, categoryId });

describe("monthly spending", () => {
  const months = monthlySpend(
    [
      row("2026-12-02T12:00:00+08:00", -30_000, "food"),
      row("2026-12-03T12:00:00+08:00", 10_000, "food"), // a refund
      row("2026-12-04T12:00:00+08:00", -50_000, null),
      row("2026-10-31T23:30:00+08:00", -1_000, "gone"),
    ],
    new Map([["food", "Food"]]),
    isoDate("2026-12-08"),
  );
  it("goes from this month back to the first with spending, keeping empty months between", () => {
    expect(months.map((m) => [m.month, m.total])).toEqual([["2026-12", 70_000], ["2026-11", 0], ["2026-10", 1_000]]);
  });
  it("lists categories biggest first, with refunds taken off", () => {
    expect(months[0]!.categories).toEqual([{ id: null, name: "No category", amount: 50_000 }, { id: "food", name: "Food", amount: 20_000 }]);
    expect(months[2]!.categories[0]!.name).toBe("Removed category");
  });
  it("shows just this month when there is nothing", () => {
    expect(monthlySpend([], new Map(), isoDate("2026-12-08"))).toEqual([{ month: "2026-12", total: 0, categories: [] }]);
  });
});
