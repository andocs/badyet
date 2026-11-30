import { describe, expect, it } from "vitest";
import { yearMonth } from "@/lib/domain/dates";
import { allocateFunds } from "@/lib/engine/funds";
import type { ProjectionInput } from "@/lib/engine/projection";
import type { Fund } from "@/lib/engine/types";
import { money } from "@/lib/domain/money";
import { validateFund } from "./input";
import { budgetChoices, NORMAL, onBudget, SCHEDULED } from "./budget-choice";

const plans = [{ id: "trip", name: "Trip", from: { month: yearMonth("2027-03"), cutoff: "first" as const }, to: { month: yearMonth("2027-04"), cutoff: "second" as const } }];
const input = { start: yearMonth("2027-01") } as ProjectionInput;

describe("forecast by budget", () => {
  it("offers nothing with one budget", () => {
    expect(budgetChoices([])).toEqual([]);
    expect(budgetChoices(plans).map((c) => c.key)).toEqual([SCHEDULED, NORMAL]);
  });
  it("keeps every plan to its own dates, and ignores a stale choice", () => {
    const second = { ...plans[0]!, id: "move", name: "Move" };
    const both = [...plans, second];
    expect(budgetChoices(both).map((c) => c.label)).toEqual(["With all plans", "Normal budget only", "Only Trip", "Only Move"]);
    expect(budgetChoices(plans)[0]).toMatchObject({ label: "With Trip", note: "Trip applies from the Mar 2027 1st cutoff to the Apr 2027 2nd cutoff. The normal budget covers the rest." });
    expect(onBudget(input, plans, NORMAL).forcePlan).toBeNull();
    expect(onBudget(input, both, "move").plans).toEqual([second]);
    expect("forcePlan" in onBudget(input, both, "move")).toBe(false);
    expect("forcePlan" in onBudget(input, plans, SCHEDULED)).toBe(false);
    expect("forcePlan" in onBudget(input, plans, "deleted")).toBe(false);
  });
});

describe("a fixed monthly fund with no cap", () => {
  const fund = (over: Partial<Fund> & Pick<Fund, "id" | "rule" | "priority">): Fund => ({
    name: over.id, target: null, tranches: null, maxPerMonth: null, fixedAmount: null, resetMonth: null, linkedAccountId: null, shareBp: null, startBalance: null, ...over,
  });
  const funds = [fund({ id: "gift", rule: "fixed", priority: 1, fixedAmount: money(100_00) }), fund({ id: "rest", rule: "cap", priority: 2 })];

  it("can be saved", () => {
    expect(validateFund({ name: "Gifts", rule: "fixed", fixedAmount: 100_00, target: null }).ok).toBe(true);
  });
  it("takes its monthly amount every month and none of the bonus savings", () => {
    const run = allocateFunds(funds, {}, [1, 2, 3].map((n) => ({ month: yearMonth(`2027-0${n + 1}`), pool: money(500_00), bonusSavings: money(n === 1 ? 1_000_00 : 0) })));
    expect(run[2]!.funds.find((f) => f.fundId === "gift")!.balanceAfter).toBe(300_00);
    expect(run[0]!.funds.find((f) => f.fundId === "gift")!.bonus).toBe(0);
    expect(run[0]!.funds.find((f) => f.fundId === "rest")!.bonus).toBe(1_000_00);
  });
});
