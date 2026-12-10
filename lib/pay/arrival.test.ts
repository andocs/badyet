import { describe, expect, it } from "vitest";
import { allowance2, noAssumptions, p, settings, startEvent, ym } from "@/lib/engine/fixtures";
import type { BonusRule } from "@/lib/engine/types";
import type { SalaryInput } from "@/lib/salary/view";
import { arrivalTakeHome } from "./arrival";

const thirteenth: BonusRule = { id: "b13", payslipCutoff: "first", recurrence: "yearly", kind: "thirteenth", name: "13th month", payMonth: 12, formula: "base_multiple", baseMultipleBp: 10_000, deMinimis: p(0), splits: [] };
const salary: SalaryInput = { events: [startEvent], allowances: [allowance2], assumptions: noAssumptions, settings, templates: [], bonusRules: [thirteenth], bonusInstances: [] };

describe("what should land on a payday", () => {
  it("includes a bonus paid with that cutoff", () => {
    const withBonus = arrivalTakeHome(salary, ym("2026-12"), "first");
    const without = arrivalTakeHome({ ...salary, bonusRules: [] }, ym("2026-12"), "first");
    expect(withBonus).toBeGreaterThan(without);
  });

  it("leaves the other cutoff and other months alone", () => {
    for (const [month, cutoff] of [["2026-12", "second"], ["2026-11", "first"]] as const) {
      expect(arrivalTakeHome(salary, ym(month), cutoff)).toBe(arrivalTakeHome({ ...salary, bonusRules: [] }, ym(month), cutoff));
    }
  });
});
