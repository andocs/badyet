import { describe, expect, it } from "vitest";
import { fromSave, isDirty, monthSave } from "./builder-save";
import type { BuilderLayout, BuilderLine } from "./month-edits";

const tax: BuilderLine = { kind: "deduction", label: "Income tax", source: "income_tax" };
const sss: BuilderLine = { kind: "deduction", label: "SSS", source: "sss" };
const saved: BuilderLayout = { first: [tax], second: [tax, sss] };
const loan: BuilderLine = { kind: "deduction", label: "Loan", source: "custom", amountOverride: 500 };

describe("saving one payslip", () => {
  it("knows which cutoff has changes", () => {
    const now = { first: [tax, loan], second: saved.second };
    expect(isDirty(saved, now, [], "first")).toBe(true);
    expect(isDirty(saved, now, [], "second")).toBe(false);
  });

  it("saves an added line and a typed amount for this month only", () => {
    const now = { first: [{ ...tax, amountOverride: 100 }, loan], second: saved.second };
    expect(monthSave(saved, now, [], "first")).toEqual({ edits: [
      { cutoff: "first", source: "income_tax", label: "Income tax", amount: 100 },
      { cutoff: "first", source: "extra", label: "Loan", amount: 500, kind: "deduction", taxable: false },
    ] });
  });

  it("will not remove a line for one month", () => {
    expect(monthSave(saved, { first: [], second: saved.second }, [], "first")).toHaveProperty("error");
  });

  it("keeps the other cutoff's saved lines unless a line moved across", () => {
    const unsaved = { first: [tax, loan], second: [tax, sss, { ...loan, label: "Other" }] };
    expect(fromSave(saved, unsaved, "first")).toEqual({ moved: false, layout: { first: unsaved.first, second: saved.second } });
    const crossed = { first: [tax, sss], second: [tax] };
    expect(fromSave(saved, crossed, "first")).toEqual({ moved: true, layout: crossed });
  });
});
