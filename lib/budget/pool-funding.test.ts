import { describe, expect, it } from "vitest";
import { isoDate, yearMonth } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import { noAssumptions, p, settings, startEvent } from "@/lib/engine/fixtures";
import type { LineRow } from "./view";
import type { PlanSpan } from "./plans";
import { poolFunding } from "./pool-funding";

const line = (id: string, over: Partial<LineRow> = {}): LineRow => ({
  id, name: "Contingency", categoryId: "c", rule: "fixed", amount: p(1_000), cutoff: "both", feedsSavings: false, countsToDaily: false, kind: "rto_contingency", accountId: null, sort: 0, planId: null, ...over,
});
const second: PlanSpan = { id: "second", name: "Second", from: { month: yearMonth("2027-03"), cutoff: "first" }, to: { month: yearMonth("2027-12"), cutoff: "second" } };

const data = (lines: LineRow[], plans: PlanSpan[], today: string, month: string) => ({
  salary: { input: { events: [startEvent], allowances: [], assumptions: noAssumptions, settings, templates: [], bonusRules: [], bonusInstances: [] }, thisMonth: yearMonth(month), placeable: [], paydays: { first: 10, second: 25 } },
  lines,
  plans,
  allocations: [],
  pools: [{ id: "pool", name: "RTO contingency", lineId: "cont", keepUpTo: null, createdOn: isoDate("2027-01-12"), entries: [] }],
  paydays: { first: 10, second: 25 },
  today: isoDate(today),
  period: { start: isoDate(today), end: isoDate(today), which: 1 as const, month: yearMonth(month) },
});
const funded = (d: ReturnType<typeof data>) => poolFunding(d).funded("cont", isoDate("2027-01-12"));

describe("pool funding", () => {
  it("adds each cutoff at what the budget in force then gave it", () => {
    // Four cutoffs on the normal budget (Jan and Feb), then March's first two on the second budget.
    const d = data([line("cont"), line("copy", { planId: "second", amount: p(300) })], [second], "2027-03-30", "2027-03");
    expect(funded(d)).toBe(money(4 * p(1_000) + 2 * p(300)));
  });

  it("keeps a line on one cutoff a month funded during the other cutoff", () => {
    const d = data([line("cont", { cutoff: "second" })], [], "2027-03-12", "2027-03");
    // January's and February's second cutoffs.
    expect(funded(d)).toBe(money(2 * p(1_000)));
  });

  it("is nothing for a pool with no line", () => {
    expect(poolFunding(data([line("cont")], [], "2027-03-12", "2027-03")).funded(null, isoDate("2027-01-12"))).toBe(0);
  });
});
