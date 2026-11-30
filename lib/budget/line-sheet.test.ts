import { describe, expect, it } from "vitest";
import { goalMonths, lineSummary, monthlyOf, sheetKind, type SummaryInput } from "./line-sheet";

const base: SummaryInput = { rule: "fixed", cutoff: "both", first: 100, second: null, percent: NaN, takeHome: 10_000 };
const say = (over: Partial<SummaryInput>) => Object.values(lineSummary({ ...base, ...over }, String)).join("");

describe("add-line sheets", () => {
  it("gives each main group its own sheet", () => {
    expect(sheetKind({ name: "Essentials", feedsSavings: false })).toBe("essentials");
    expect(sheetKind({ name: "Wants", feedsSavings: false })).toBe("wants");
    expect(sheetKind({ name: "Savings", feedsSavings: true })).toBe("savings");
    expect(sheetKind({ name: "Family", feedsSavings: false })).toBe("essentials");
  });
  it("sums up a line whose two cutoffs differ", () => {
    expect(say({ second: 250 })).toBe("350 a month: 100 in the 1st cutoff, 250 in the 2nd.");
    expect(say({})).toBe("200 a month, 100 each cutoff.");
    expect(say({ second: 100 })).toBe("200 a month, 100 each cutoff.");
    expect(say({ second: 0 })).toBe("100 a month: 100 in the 1st cutoff, 0 in the 2nd.");
  });
  it("handles one cutoff, a percent and what is left", () => {
    expect(say({ cutoff: "second" })).toBe("100 a month, in the 2nd cutoff.");
    expect(monthlyOf({ ...base, rule: "pct", percent: 10 })).toBe(1_000);
    expect(say({ rule: "rest" })).toBe("Takes whatever the other lines leave.");
    expect(say({ first: undefined })).toBe("Enter an amount.");
    expect(say({ second: undefined })).toBe("Enter an amount.");
  });
  it("counts the months to a goal", () => {
    expect(goalMonths(45_000, 3_000)).toBe(15);
    expect(goalMonths(100, 30)).toBe(4);
    expect(goalMonths(0, 30)).toBeNull();
  });
});
