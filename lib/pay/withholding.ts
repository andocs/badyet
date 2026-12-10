/**
 * Cumulative-averaging withholding, applied to every cutoff alike (spec from the owner, verified against six real payslips).
 * Pure: no database and no payslip. Amounts are pesos. Full precision inside; only ytdTaxDue and the final amounts are rounded.
 */

/** The tables, keyed by tax year. Both are the revised 2023 schedules; add a year here when its schedule changes. */
export interface WithholdingTables {
  semiMonthly: readonly [number, number, number, number][]; // [lower, fixed, rate, ...] see semiMonthlyTax
  annual: readonly [number, number, number, number][];
}

const SEMI_MONTHLY_BANDS = [
  { lower: 0, fixed: 0, rate: 0 },
  { lower: 10_417, fixed: 0, rate: 0.15 },
  { lower: 16_667, fixed: 937.5, rate: 0.2 },
  { lower: 33_333, fixed: 4_270.7, rate: 0.25 },
  { lower: 83_333, fixed: 16_770.7, rate: 0.3 },
  { lower: 333_333, fixed: 91_770.7, rate: 0.35 },
] as const;

const ANNUAL_BANDS = [
  { lower: 0, fixed: 0, rate: 0 },
  { lower: 250_000, fixed: 0, rate: 0.15 },
  { lower: 400_000, fixed: 22_500, rate: 0.2 },
  { lower: 800_000, fixed: 102_500, rate: 0.25 },
  { lower: 2_000_000, fixed: 402_500, rate: 0.3 },
  { lower: 8_000_000, fixed: 2_202_500, rate: 0.35 },
] as const;

type Band = { lower: number; fixed: number; rate: number };

/** Tax on a band table: the band the amount falls in, its fixed part, plus the rate over that band's lower bound. */
function bandTax(bands: readonly Band[], amount: number): number {
  let band = bands[0]!;
  for (const b of bands) if (amount > b.lower) band = b;
  return band.fixed + band.rate * (amount - band.lower);
}

/** Withholding table per tax year. */
export const WITHHOLDING_TABLES: Record<number, { semiMonthly: readonly Band[]; annual: readonly Band[] }> = {
  2025: { semiMonthly: SEMI_MONTHLY_BANDS, annual: ANNUAL_BANDS },
  2026: { semiMonthly: SEMI_MONTHLY_BANDS, annual: ANNUAL_BANDS },
};

/** The table for a tax year. A year with no table yet uses the latest one before it (the same schedule until a change is entered). */
export function tablesFor(year: number): { semiMonthly: readonly Band[]; annual: readonly Band[] } {
  const known = Object.keys(WITHHOLDING_TABLES).map(Number).sort((x, y) => x - y);
  const use = known.filter((y) => y <= year).pop() ?? known[0]!;
  return WITHHOLDING_TABLES[use]!;
}
export const semiMonthlyTax = (year: number, avg: number): number => bandTax(tablesFor(year).semiMonthly, avg);
export const annualTax = (year: number, taxable: number): number => bandTax(tablesFor(year).annual, taxable);

/** Round half up to centavos, sign-aware, tolerant of binary floating error (x.xx5 is rounded up). */
export function roundHalfUp(x: number, places = 2): number {
  const f = 10 ** places;
  const sign = x < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(x) * f + 1e-7)) / f;
}

export interface CutoffInput {
  year: number;
  /** Cutoff number in the calendar year: Jan 1–15 = 1, Jan 16–31 = 2, ..., Dec 16–31 = 24. */
  n: number;
  priorYtdTaxable: number;
  priorYtdTax: number;
  currentTaxable: number;
  /** The tax actually withheld on this cutoff (a corrected payslip, or a tax override). When given it is the tax, not the formula. */
  actualWithheld?: number;
}

export interface CutoffResult {
  ytdTaxable: number;
  ytdTaxDue: number;
  /** The year-to-date tax withheld, to carry to the next cutoff. Equals ytdTaxDue unless tax was withheld differently. */
  ytdWithheld: number;
  taxThisCutoff: number;
  /** Set at the last cutoff of the year only: the year-end "Tax adjustment for BIR" line. */
  birAdjustment?: number;
  totalYtdTaxWithheld?: number;
  /** Negative tax this cutoff: a refund after over-withholding. Logged, unverified. */
  warning?: string;
}

export function cutoffWithholding(input: CutoffInput): CutoffResult {
  const { year, n, priorYtdTaxable, priorYtdTax, currentTaxable, actualWithheld } = input;
  const ytdTaxable = priorYtdTaxable + currentTaxable;
  const avg = ytdTaxable / n;
  const ytdTaxDue = roundHalfUp(n * semiMonthlyTax(year, avg), 2);
  const taxThisCutoff = actualWithheld !== undefined ? roundHalfUp(actualWithheld, 2) : roundHalfUp(ytdTaxDue - priorYtdTax, 2);
  const ytdWithheld = roundHalfUp(priorYtdTax + taxThisCutoff, 2);
  const result: CutoffResult = { ytdTaxable, ytdTaxDue, ytdWithheld, taxThisCutoff };
  if (taxThisCutoff < 0) result.warning = `Negative withholding (${taxThisCutoff}) at cutoff ${n}: a refund after over-withholding. Unverified.`;
  if (n === 24) {
    const birAdjustment = roundHalfUp(annualTax(year, ytdTaxable), 2) - ytdTaxDue;
    result.birAdjustment = roundHalfUp(birAdjustment, 2);
    result.totalYtdTaxWithheld = roundHalfUp(ytdTaxDue + birAdjustment, 2);
  }
  return result;
}
