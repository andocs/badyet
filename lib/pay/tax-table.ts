import { money } from "@/lib/domain/money";
import type { TaxRow } from "@/lib/domain/pay";

// Philippine TRAIN annual income tax brackets, as used by the old app.
// The schedule in force from 1 Jan 2023. Checked in Nov 2026 against several published 2026 guides
// (they all show these brackets); not checked against a BIR issuance. Amounts are in centavos.
const p = (pesos: number) => money(pesos * 100);

export const TAX_ROWS: readonly TaxRow[] = [
  { lower: p(0), upper: p(250_000), fixed: p(0), rateBp: 0 },
  { lower: p(250_000), upper: p(400_000), fixed: p(0), rateBp: 1500 },
  { lower: p(400_000), upper: p(800_000), fixed: p(22_500), rateBp: 2000 },
  { lower: p(800_000), upper: p(2_000_000), fixed: p(102_500), rateBp: 2500 },
  { lower: p(2_000_000), upper: p(8_000_000), fixed: p(402_500), rateBp: 3000 },
  { lower: p(8_000_000), upper: null, fixed: p(2_202_500), rateBp: 3500 },
];

// PhilHealth lives in ./philhealth.ts (2.5% employee share with a 10,000 floor and 100,000 ceiling).

/**
 * The BIR withholding table for a semi-monthly pay period (revised, effective 1 January 2023). Used for the first cutoff, which is
 * one semi-monthly pay. Amounts in centavos; each bracket's tax is its fixed part plus the rate over its lower bound.
 */
export const SEMI_MONTHLY_ROWS: readonly TaxRow[] = [
  { lower: p(0), upper: p(10_417), fixed: p(0), rateBp: 0 },
  { lower: p(10_417), upper: p(16_667), fixed: p(0), rateBp: 1500 },
  { lower: p(16_667), upper: p(33_333), fixed: p(937.5), rateBp: 2000 },
  { lower: p(33_333), upper: p(83_333), fixed: p(4_270.7), rateBp: 2500 },
  { lower: p(83_333), upper: p(333_333), fixed: p(16_770.7), rateBp: 3000 },
  { lower: p(333_333), upper: null, fixed: p(91_770.7), rateBp: 3500 },
];
