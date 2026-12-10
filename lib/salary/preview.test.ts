import { describe, expect, it } from "vitest";
import { allowance2, noAssumptions, p, settings, startEvent, ym } from "@/lib/engine/fixtures";
import { payForMonth } from "@/lib/engine/projection";
import { validateAllowance } from "./allowance";
import { compareRows, firstPaidMonth, taxOnSlips } from "./preview";
import { eventRows, salaryAt, type SalaryInput } from "./view";

const rice = { id: "r", payslipCutoff: "first" as const, name: "Rice", amount: p(2_000), frequency: "monthly" as const, taxable: false, startsOn: ym("2026-01") };
const input: SalaryInput = {
  events: [startEvent, { id: "x", effectiveMonth: ym("2026-01"), kind: "allowance", allowanceId: "al2", status: "confirmed" }, { id: "y", effectiveMonth: ym("2026-01"), kind: "allowance", allowanceId: "r", status: "confirmed" }],
  allowances: [allowance2, rice],
  assumptions: noAssumptions,
  settings: { ...settings, savingsPlanBp: 600 },
  templates: [],
  bonusRules: [],
  bonusInstances: [],
};

describe("what an event adds", () => {
  it("is only its own money, even when it starts with the salary", () => {
    const rows = eventRows(input).filter((r) => r.event.kind === "allowance");
    expect(rows.map((r) => r.delta)).toEqual([p(2_000), p(2_000)]);
    expect(rows.every((r) => r.per === "month")).toBe(true);
  });

  it("is shown per year for a yearly allowance", () => {
    const yearly = { ...input, allowances: [allowance2, { ...rice, frequency: "yearly" as const, payMonth: 6 }] };
    expect(eventRows(yearly).find((r) => r.event.id === "y")).toMatchObject({ per: "year", delta: p(2_000) });
  });
});

describe("the before and after table", () => {
  it("adds up to take-home, with every deduction in it", () => {
    const salary = salaryAt(input, ym("2026-03"));
    const pay = payForMonth(input, ym("2026-03"), { includeExpected: true, withBonuses: false });
    const rows = compareRows(pay, pay, salary, salary);
    expect(rows.reduce((t, r) => t + r.after, 0)).toBe(pay.takeHome);
    expect(rows.map((r) => r.label)).toContain("Savings plan");
    expect(-rows.find((r) => r.label === "Income tax")!.after).toBe(taxOnSlips(pay));
  });

  it("waits for a yearly allowance's pay month", () => {
    expect(firstPaidMonth(ym("2026-03"), 6)).toBe("2026-06");
    expect(firstPaidMonth(ym("2026-07"), 6)).toBe("2027-06");
    expect(firstPaidMonth(ym("2026-07"), null)).toBe("2026-07");
  });
});

describe("an edited allowance", () => {
  const ok = { name: "Rice", amount: 100, frequency: "monthly", payMonth: null, startsOn: "2026-01", endsOn: null, cutoff: "first", taxable: false };
  it("cannot end before it starts, and a yearly one needs its month", () => {
    expect(validateAllowance(ok).ok).toBe(true);
    expect(validateAllowance({ ...ok, endsOn: "2025-12" }).ok).toBe(false);
    expect(validateAllowance({ ...ok, frequency: "yearly" }).ok).toBe(false);
  });
});
