import { describe, expect, it } from "vitest";
import { formulaFor, validateRule } from "@/lib/bonuses/input";
import { allowance2, noAssumptions, p, settings, startEvent, ym } from "./fixtures";
import { runProjection } from "./projection";
import type { BonusRule } from "./types";

const big: BonusRule = { id: "a", payslipCutoff: "first", recurrence: "yearly", kind: "custom", name: "Retention", payMonth: 3, formula: "fixed", fixedAmount: p(200_000), deMinimis: p(0), splits: [] };
const later: BonusRule = { ...big, id: "b", name: "Later", payMonth: 6 };
const run = (rules: BonusRule[], start = "2026-03") =>
  runProjection({ start: ym(start), months: 1, events: [startEvent], allowances: [allowance2], assumptions: noAssumptions, settings, bonusRules: rules, bonusInstances: [], lines: [], funds: [], fundStart: {} }, { includeExpected: false })[0]!;

describe("a non-taxable bonus", () => {
  it("is not taxed, and leaves the payslip's income tax alone", () => {
    const m = run([{ ...big, taxable: false }]);
    expect(m.bonuses[0]).toMatchObject({ tax: p(0), net: p(200_000), exempt: p(0), deMinimis: p(0), taxFree: true });
    expect(m.pay.taxableFirst).toBe(run([]).pay.taxableFirst);
    expect(run([big]).bonuses[0]!.tax).toBeGreaterThan(0);
  });

  it("uses none of the yearly cap, so a later bonus keeps all of it", () => {
    const after = run([{ ...big, taxable: false }, later], "2026-06").bonuses[0]!;
    expect(after.exempt).toBe(p(90_000));
  });
});

describe("the 13th month and CIP follow their kind", () => {
  it("fixes their calculation and lets the others choose", () => {
    expect(formulaFor("thirteenth", "fixed")).toBe("base_multiple");
    expect(formulaFor("cip", "fixed")).toBe("eligible_x_component_x_multiplier");
    expect(formulaFor("custom", "eligible_x_component_x_multiplier")).toBe("fixed");
    expect(formulaFor("oneoff", "base_multiple")).toBe("base_multiple");
  });

  it("drops de minimis from a non-taxable bonus and keeps the 13th month taxable", () => {
    const base = { name: "X", recurrence: "yearly", kind: "custom", payMonth: 3, cutoff: "first", formula: "fixed", fixedAmount: 100, deMinimis: 50, taxable: false };
    expect(validateRule(base)).toMatchObject({ ok: true, value: { taxable: false, deMinimis: 0 } });
    expect(validateRule({ ...base, kind: "thirteenth", formula: "base_multiple", baseMultipleBp: 10_000, deMinimis: 0 })).toMatchObject({ ok: true, value: { taxable: true } });
  });
});
