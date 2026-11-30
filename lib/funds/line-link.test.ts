import { describe, expect, it } from "vitest";
import { yearMonth } from "@/lib/domain/dates";
import { p, noAssumptions, settings, startEvent } from "@/lib/engine/fixtures";
import { allocateFunds } from "@/lib/engine/funds";
import { runProjection, type ProjectionInput } from "@/lib/engine/projection";
import type { BudgetLine, Fund } from "@/lib/engine/types";
import { NORMAL, SCHEDULED, onBudget } from "./budget-choice";

const line = (id: string, over: Partial<BudgetLine> = {}): BudgetLine => ({
  id, name: id, rule: "fixed", amount: p(1_000), cutoff: "both", feedsSavings: true, countsToDaily: false, kind: "normal", planId: null, ...over,
});
const fund = (id: string, priority: number, over: Partial<Fund> = {}): Fund => ({ id, name: id, priority, rule: "cap", target: null, tranches: null, maxPerMonth: null, fixedAmount: null, resetMonth: null, linkedAccountId: null, shareBp: null, startBalance: null, ...over });

/** The normal budget saves for travel and gadgets; the second budget has no travel line. "Whatever is left" is savings in both. */
const input = (travel: Partial<Fund> = {}): ProjectionInput => ({
  start: yearMonth("2027-01"), months: 2, events: [startEvent], allowances: [], assumptions: noAssumptions, settings, bonusRules: [], bonusInstances: [],
  lines: [
    line("travel", { fundId: "travel" }), line("gadgets", { fundId: "gadgets" }), line("rest", { rule: "rest" }),
    line("gadgets-2", { planId: "second", fundId: "gadgets" }), line("rest-2", { planId: "second", rule: "rest" }),
  ],
  funds: [fund("travel", 1, travel), fund("gadgets", 2), fund("buffer", 3)], fundStart: {},
});
const balance = (i: ProjectionInput, id: string) => runProjection(i, { includeExpected: false })[1]!.funds.funds.find((f) => f.fundId === id)!.balanceAfter;

describe("savings lines linked to funds", () => {
  it("gives a fund nothing under a budget that has no line for it, though both budgets save the same in total", () => {
    const normal = { ...input(), forcePlan: null };
    const second = { ...input(), forcePlan: "second" };
    expect(runProjection(second, { includeExpected: false })[0]!.budget.savingsPool).toBe(runProjection(normal, { includeExpected: false })[0]!.budget.savingsPool);
    expect(balance(normal, "travel")).toBe(p(4_000));
    expect(balance(second, "travel")).toBe(0);
    expect(balance(second, "gadgets")).toBe(p(4_000));
    // What travel's line would have had is shared savings under the second budget.
    expect(balance(second, "buffer")).toBe(balance(normal, "buffer") + p(4_000));
  });

  it("sends what a full fund cannot take to shared savings", () => {
    const run = runProjection({ ...input({ target: p(2_500) }), forcePlan: null }, { includeExpected: false });
    expect(run[1]!.funds.funds.find((f) => f.fundId === "travel")!.balanceAfter).toBe(p(2_500));
    const total = (m: number) => run[m]!.funds.funds.reduce((t, f) => t + f.amount, 0);
    expect(total(0) + total(1)).toBe(run[0]!.budget.savingsPool + run[1]!.budget.savingsPool);
  });

  it("lets a fund top up from shared savings only when asked", () => {
    expect(balance({ ...input(), forcePlan: null }, "travel")).toBe(p(4_000));
    expect(balance({ ...input({ topUp: true }), forcePlan: null }, "travel")).toBeGreaterThan(p(4_000));
  });

  it("changes nothing when no line is linked", () => {
    const plain = input();
    const unlinked = { ...plain, lines: plain.lines.map((l) => ({ ...l, fundId: null })), forcePlan: null };
    expect(balance(unlinked, "travel")).toBeGreaterThan(p(4_000));
    expect(balance(unlinked, "gadgets")).toBe(0);
  });

  it("sends a skipped fund's line to shared savings that month", () => {
    const skipped = { ...input(), forcePlan: null, overrides: [{ month: yearMonth("2027-01"), order: null, pins: {}, skips: ["travel"], overflow: null }] };
    expect(balance(skipped, "travel")).toBe(p(2_000));
  });
});


describe("bonus savings and a fund fed by its lines", () => {
  // A new fund with no cap, whose only line is in the second budget.
  const funds = [fund("emergency", 1, { target: p(5_000) }), fund("trip", 2)];
  const month = (m: string) => ({ month: yearMonth(m), pool: p(0), bonusSavings: p(20_000) });
  const trip = (lineOnly: string[], first?: string, lineCredit = 0) =>
    allocateFunds(funds, {}, [{ ...month("2027-01"), lineCredits: lineCredit ? { trip: p(lineCredit) } : {} }], first ? [{ month: yearMonth("2027-01"), order: null, pins: {}, skips: [], overflow: first }] : [], null, new Set(lineOnly))[0]!.funds.find((f) => f.fundId === "trip")!;

  it("gives it none, so a budget without its line adds nothing", () => {
    expect(trip(["trip"]).bonus).toBe(0);
    expect(trip(["trip"]).balanceAfter).toBe(0);
  });

  it("counts bonuses in a month the budget has its line", () => {
    expect(trip(["trip"], undefined, 1_000).bonus).toBe(p(15_000));
  });

  it("gives it bonus savings when it tops up, or when you put it first for a month", () => {
    expect(trip([]).bonus).toBe(p(15_000));
    expect(trip(["trip"], "trip").bonus).toBe(p(20_000));
  });
});

describe("a plan keeps to its dates", () => {
  const span = { id: "second", name: "Second", from: { month: yearMonth("2027-02"), cutoff: "first" as const }, to: { month: yearMonth("2027-02"), cutoff: "second" as const } };
  const trip: ProjectionInput = { ...input(), months: 5, plans: [span], lines: [...input().lines, line("trip-2", { planId: "second", fundId: "trip" })], funds: [...input().funds, fund("trip", 4)] };
  const months = (i: ProjectionInput) => runProjection(i, { includeExpected: false }).map((m) => m.funds.funds.find((f) => f.fundId === "trip")!.balanceAfter);

  it("fills a plan-only fund during the plan and stops when it ends", () => {
    expect(months(onBudget(trip, [span], SCHEDULED))).toEqual([0, p(2_000), p(2_000), p(2_000), p(2_000)]);
  });

  it("leaves it empty with the normal budget only", () => {
    expect(months(onBudget(trip, [span], NORMAL))).toEqual([0, 0, 0, 0, 0]);
  });
});
