import { describe, expect, it } from "vitest";
import { fakeDb } from "@/lib/test/fake-db";
import { CHOOSE_FUND, applyFundChoice, canHaveFund, checkFundChoice, choiceFrom, fedBy, readFundChoice, saveTopUp } from "./fund-link";

const FUND = "11111111-1111-1111-1111-111111111111";
const tables = () => ({
  category_groups: [{ id: "sav", feeds_savings: true }, { id: "ess", feeds_savings: false }] as Record<string, unknown>[],
  categories: [{ id: "c-sav", group_id: "sav" }, { id: "c-ess", group_id: "ess" }] as Record<string, unknown>[],
  funds: [{ id: FUND, name: "Travel", priority: 2 }] as Record<string, unknown>[],
  budget_lines_v2: [
    { id: "normal", name: "Gadgets", category_id: "c-sav", fund_id: null },
    { id: "second", name: "Gadgets", category_id: "c-sav", fund_id: null },
    { id: "taken", name: "Gadgets", category_id: "c-sav", fund_id: FUND },
    { id: "other", name: "Trips", category_id: "c-sav", fund_id: null },
  ] as Record<string, unknown>[],
});
const line = { id: "normal", name: "Gadgets", categoryId: "c-sav" };

describe("linking a savings line to a fund", () => {
  it("asks a new savings line to choose", () => {
    expect(choiceFrom("", "", null)).toEqual({ error: CHOOSE_FUND });
    expect(choiceFrom("none", "", null)).toEqual({ id: null });
    expect(choiceFrom("new", " Gadgets ", 500000)).toEqual({ create: { name: "Gadgets", target: 500000 } });
    expect(choiceFrom(FUND, "", null)).toEqual({ id: FUND });
  });
  it("checks what the editor sends", () => {
    expect(readFundChoice({})).toBeUndefined();
    expect(readFundChoice({ fund: { id: "x" } })).toHaveProperty("error");
    expect(readFundChoice({ fund: { create: { name: "", target: null } } })).toHaveProperty("error");
    expect(readFundChoice({ fund: { create: { name: "A", target: -1 } } })).toHaveProperty("error");
    expect(readFundChoice({ fund: { id: FUND } })).toEqual({ id: FUND });
  });
  it("is only for savings lines that are not whatever is left", async () => {
    const db = fakeDb(tables());
    expect(await canHaveFund(db, "c-sav", "fixed")).toBe(true);
    expect(await canHaveFund(db, "c-sav", "rest")).toBe(false);
    expect(await canHaveFund(db, "c-ess", "fixed")).toBe(false);
  });
  it("refuses a second fund with the same name", async () => {
    expect(await checkFundChoice(fakeDb(tables()), { create: { name: "travel", target: null } })).toHaveProperty("error");
    expect(await checkFundChoice(fakeDb(tables()), { create: { name: "Gadgets", target: null } })).toEqual({ ok: true });
  });
  it("makes the new fund, and links the same line in your other budgets only where it has none", async () => {
    const t = tables();
    expect(await applyFundChoice(fakeDb(t), line, { create: { name: "Gadgets", target: null } })).toEqual({ ok: true });
    const made = t.funds[1]!;
    expect(made).toMatchObject({ name: "Gadgets", rule: "cap", target: null });
    expect(t.budget_lines_v2.map((l) => l.fund_id)).toEqual([made.id, made.id, FUND, null]);
  });
  it("removes only this line's link", async () => {
    const t = tables();
    await applyFundChoice(fakeDb(t), { ...line, id: "taken" }, { id: null });
    expect(t.budget_lines_v2.map((l) => l.fund_id)).toEqual([null, null, null, null]);
  });
  it("leaves top-up alone when the editor did not show it", async () => {
    const t = tables();
    await saveTopUp(fakeDb(t), FUND, {});
    expect(t.funds[0]).not.toHaveProperty("top_up");
    await saveTopUp(fakeDb(t), FUND, { topUp: true });
    expect(t.funds[0]!.top_up).toBe(true);
  });
  it("lists what feeds a fund, budget by budget", () => {
    const base = { name: "Gadgets", feedsSavings: true, fundId: FUND, rule: "fixed", amount: 100, amountSecond: 200, cutoff: "both" };
    expect(fedBy(FUND, [base, { ...base, planId: "p", cutoff: "first" }, { ...base, isDraft: true }], [{ id: "p", name: "Lean" }], String)).toEqual([
      { line: "Gadgets", budget: "Normal budget", amount: "300 a month" },
      { line: "Gadgets", budget: "Lean", amount: "100 a month" },
    ]);
  });
});
