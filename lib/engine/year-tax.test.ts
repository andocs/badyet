import { describe, expect, it } from "vitest";
import { isActual } from "@/lib/pay/status";
import { isoDate } from "@/lib/domain/dates";
import { allowance2, noAssumptions, p, settings, startEvent, ym } from "./fixtures";
import { runProjection, yearTax, type ProjectionInput } from "./projection";
import type { PayslipEdit } from "./types";

const input: ProjectionInput = { start: ym("2027-12"), months: 1, events: [startEvent], allowances: [allowance2], assumptions: noAssumptions, settings, bonusRules: [], bonusInstances: [], lines: [], funds: [], fundStart: {} };
const month = (edits: PayslipEdit[], m = "2027-03") => runProjection({ ...input, start: ym(m), settings: { ...settings, monthEdits: edits } }, { includeExpected: false })[0]!.pay;
const edit = (e: Partial<PayslipEdit>): PayslipEdit => ({ month: ym("2027-03"), cutoff: "first", source: "base_share", label: "Basic pay", amount: p(10_000), ...e });

describe("one-month changes to any line", () => {
  it("changes basic pay for that month and taxes the new amount", () => {
    const plain = month([]);
    const more = month([edit({ amount: p(60_000) })]);
    expect(more.first.lines.find((l) => l.source === "base_share")!.amount).toBe(p(60_000));
    expect(more.taxableFirst).toBeGreaterThan(plain.taxableFirst);
    expect(month([edit({ amount: p(60_000) })], "2027-04").first.takeHome).toBe(month([], "2027-04").first.takeHome);
  });

  it("adds a line for that month only, taxed only when it says so", () => {
    const free = month([edit({ source: "extra", label: "Reimbursement", kind: "earning", taxable: false, amount: p(500) })]);
    expect(free.first.lines.at(-1)).toMatchObject({ label: "Reimbursement", amount: p(500), kind: "earning" });
    expect(free.taxableFirst).toBe(month([]).taxableFirst);
    const taxed = month([edit({ source: "extra", label: "Overtime", kind: "earning", taxable: true, amount: p(500) })]);
    expect(taxed.taxableFirst).toBe(month([]).taxableFirst + p(500));
  });
});

describe("the year's tax", () => {
  it("is nothing to adjust when every payslip is the same and unchanged", () => {
    expect(yearTax(input, 2027).difference).toBe(0);
  });

  it("gives back what was over-withheld, on December's second payslip", () => {
    const over = { ...settings, monthEdits: [edit({ source: "income_tax", label: "Income tax", amount: p(30_000) })] };
    const t = yearTax({ ...input, settings: over }, 2027);
    expect(t.difference).toBeGreaterThan(0);
    const dec = runProjection({ ...input, settings: over, yearTax: true }, { includeExpected: false })[0]!.pay;
    expect(dec.second.lines.at(-1)).toMatchObject({ source: "year_tax", kind: "earning", amount: t.difference });
  });

  it("takes the shortfall when less was withheld", () => {
    const under = { ...settings, monthEdits: [edit({ source: "income_tax", label: "Income tax", amount: p(0) })] };
    const t = yearTax({ ...input, settings: under }, 2027);
    expect(t.difference).toBeLessThan(0);
    const dec = runProjection({ ...input, settings: under, yearTax: true }, { includeExpected: false })[0]!.pay;
    expect(dec.second.lines.at(-1)).toMatchObject({ source: "year_tax", kind: "deduction" });
  });
});

describe("actual or planned", () => {
  it("turns actual on the pay date", () => {
    const paydays = { first: 10, second: 25 };
    expect(isActual(ym("2026-12"), "first", isoDate("2026-12-10"), paydays)).toBe(true);
    expect(isActual(ym("2026-12"), "second", isoDate("2026-12-10"), paydays)).toBe(false);
  });
});
