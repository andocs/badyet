import { describe, expect, it } from "vitest";
import { annualTax, cutoffWithholding, roundHalfUp, semiMonthlyTax } from "./withholding";

const Y = 2026;

describe("tables", () => {
  it("semi-monthly and annual brackets", () => {
    expect(semiMonthlyTax(Y, 10_417)).toBe(0);
    expect(semiMonthlyTax(Y, 16_667)).toBeCloseTo(937.5, 6);
    expect(semiMonthlyTax(Y, 33_333)).toBeCloseTo(4_270.7, 6);
    expect(annualTax(Y, 649_188.2)).toBeCloseTo(72_337.64, 2);
  });
  it("rounds half up", () => {
    expect(roundHalfUp(1.005, 2)).toBe(1.01);
    expect(roundHalfUp(-1.005, 2)).toBe(-1.01);
  });
});

describe("one cutoff at a time", () => {
  it("Jan 1-15 2026", () => {
    const r = cutoffWithholding({ year: Y, n: 1, priorYtdTaxable: 0, priorYtdTax: 0, currentTaxable: 28_682.5 });
    expect(r.ytdTaxDue).toBe(3_340.6);
    expect(r.taxThisCutoff).toBe(3_340.6);
    expect(r.birAdjustment).toBeUndefined();
  });
  it("Jan 16-31 2026", () => {
    const r = cutoffWithholding({ year: Y, n: 2, priorYtdTaxable: 28_682.5, priorYtdTax: 3_340.6, currentTaxable: 38_221.99 });
    expect(r.ytdTaxDue).toBe(8_601.02);
    expect(r.taxThisCutoff).toBe(5_260.42);
  });
  it("Feb 1-15 2026", () => {
    const r = cutoffWithholding({ year: Y, n: 3, priorYtdTaxable: 66_904.49, priorYtdTax: 8_601.02, currentTaxable: 28_682.5 });
    expect(r.ytdTaxDue).toBe(11_929.7);
    expect(r.taxThisCutoff).toBe(3_328.68);
  });
  it("Feb 16-28 2026", () => {
    const r = cutoffWithholding({ year: Y, n: 4, priorYtdTaxable: 95_586.99, priorYtdTax: 11_929.7, currentTaxable: 25_298.38 });
    expect(r.ytdTaxDue).toBe(14_593.47);
    expect(r.taxThisCutoff).toBe(2_663.77);
  });
  it("Dec 1-15 2025 (n = 23)", () => {
    const r = cutoffWithholding({ year: 2025, n: 23, priorYtdTaxable: 591_778.61, priorYtdTax: 65_645.92, currentTaxable: 28_682.5 });
    expect(r.ytdTaxDue).toBe(68_986.52);
    expect(r.taxThisCutoff).toBe(3_340.6);
  });
  it("Dec 16-31 2025 (n = 24) with the BIR adjustment", () => {
    const r = cutoffWithholding({ year: 2025, n: 24, priorYtdTaxable: 620_461.11, priorYtdTax: 68_986.52, currentTaxable: 28_727.09 });
    expect(r.ytdTaxDue).toBe(72_336.04);
    expect(r.taxThisCutoff).toBe(3_349.52);
    expect(r.birAdjustment).toBe(1.6);
    expect(r.totalYtdTaxWithheld).toBe(72_337.64);
  });
});

describe("regression chain", () => {
  it("n = 1 to 4 from zero, every intermediate YTD value", () => {
    const current = [28_682.5, 38_221.99, 28_682.5, 25_298.38];
    let ytdTaxable = 0;
    let ytdTax = 0;
    const dues: number[] = [];
    current.forEach((c, i) => {
      const r = cutoffWithholding({ year: Y, n: i + 1, priorYtdTaxable: ytdTaxable, priorYtdTax: ytdTax, currentTaxable: c });
      ytdTaxable = r.ytdTaxable;
      ytdTax = r.ytdTaxDue;
      dues.push(r.ytdTaxDue);
    });
    expect(dues).toEqual([3_340.6, 8_601.02, 11_929.7, 14_593.47]);
    expect(ytdTaxable).toBeCloseTo(120_885.37, 2);
  });
});
