import type { YearMonth } from "@/lib/domain/dates";
import type { Money } from "@/lib/domain/money";

/**
 * Inputs for the rehaul engine (slice 1). These mirror the new tables in docs/rehaul/model.md, with months as
 * YearMonth ("2027-03") and money in centavos. Loading rows into these shapes is a later slice; nothing here touches the database.
 */

export type PayCutoff = "first" | "second";

export interface SalaryEvent {
  id: string;
  effectiveMonth: YearMonth;
  kind: "start" | "merit" | "promotion" | "allowance" | "adjustment";
  /** Merit by percent, basis points (500 = 5%). */
  pctBp?: number | null;
  /** Monthly base: start, promotion, or merit by amount. */
  newBase?: Money | null;
  /** An allowance change points at the allowance row. */
  allowanceId?: string | null;
  /** One month only (adjustment). */
  oneOffAmount?: Money | null;
  oneOffTaxable?: boolean;
  status: "confirmed" | "expected";
}

export interface Allowance {
  id: string;
  payslipCutoff: PayCutoff;
  name: string;
  amount: Money;
  frequency: "monthly" | "yearly";
  /** 1 to 12; the month a yearly allowance lands. */
  payMonth?: number | null;
  taxable: boolean;
  startsOn: YearMonth;
  endsOn?: YearMonth | null;
}

export interface Assumptions {
  /** Hundredths: 125 = 1.25. Used by CIP when an instance has no pick of its own. */
  cipMultiplierNum: number;
  assumedRaiseOn: boolean;
  assumedRaiseBp: number;
  /** 1 to 12. */
  assumedRaiseMonth: number;
}

/** Payroll settings. null means the standard amount: PhilHealth's rate, or the official SSS and Pag-IBIG tables. */
/** One other payroll deduction: on the 1st cutoff, the 2nd, or both (the 2nd's own amount, when it differs). */
export interface OtherDeductionItem {
  label: string;
  cutoff: "first" | "second" | "both";
  amount: Money;
  amountSecond: Money | null;
  /** The budget category (Essentials, Savings, Wants...) it is shown under on the Budget page (an id), or null. */
  groupId?: string | null;
}

/** A payslip line's amount changed for one month ("This month only"). */
/** Lines told apart by their name; for the others there is one per cutoff. */
export const NAMED_SOURCES: ReadonlySet<string> = new Set(["custom", "allowance", "bonus", "bonus_free", "de_minimis", "other_deduction", "extra"]);

export interface PayslipEdit {
  /** A line added for this month only (source "extra"): which side it is on, and whether it is taxed. */
  kind?: "earning" | "deduction";
  taxable?: boolean;
  month: YearMonth;
  cutoff: PayCutoff;
  source: string;
  /** Tells your own lines apart; the others there is one of per cutoff. */
  label: string;
  /** null = the calculated amount that month, even if the layout has a typed one. */
  amount: Money | null;
}

export interface PaySettings {
  monthEdits?: readonly PayslipEdit[];
  sssOverride: Money | null;
  philhealthOverride: Money | null;
  pagibigOverride: Money | null;
  taxOverrideFirst: Money | null;
  taxOverrideSecond: Money | null;
  /** Taken from every cutoff after tax (HMO and the like). */
  otherDeduction: Money;
  /** What it is called on the payslip, such as "HMO plan"; null = "Other deduction". */
  otherDeductionLabel?: string | null;
  /** The list of other deductions. When it has anything in it, it replaces the single one above. */
  otherDeductions?: readonly OtherDeductionItem[];
  /** Payroll savings plan, percent of basic per cutoff, basis points. */
  savingsPlanBp: number;
  /** Or a fixed amount per cutoff (wins over the percent when set). */
  savingsPlanAmount?: Money | null;
  /** The fund the plan feeds in the forecast; null = not counted as saved in any fund. */
  savingsPlanFundId?: string | null;
}

export interface BonusSplit {
  targetKind: "fund" | "gift" | "purchase" | "debt" | "wants" | "account";
  targetId?: string | null;
  label?: string | null;
  mode: "amount" | "percent";
  amount?: Money | null;
  pctBp?: number | null;
}

export interface BonusRule {
  id: string;
  payslipCutoff: PayCutoff;
  recurrence: "yearly" | "once";
  kind: "thirteenth" | "cip" | "custom" | "oneoff";
  name: string;
  /** 1 to 12. */
  payMonth: number;
  /** For `once`: the month it lands. */
  onceOn?: YearMonth | null;
  formula: "base_multiple" | "eligible_x_component_x_multiplier" | "fixed";
  /** 10000 = one month of basic pay. */
  baseMultipleBp?: number | null;
  /** CIP: eligible earnings as typed for `eligibleRefYear`. */
  eligibleAmount?: Money | null;
  /** The year the eligible figure was typed for; later years scale with base pay. */
  eligibleRefYear?: number | null;
  /** Over 10,000,000. */
  componentNum?: number | null;
  fixedAmount?: Money | null;
  deMinimis: Money;
  /** False = tax-free in full and outside the yearly cap. Left out means taxable; the 13th month ignores it. */
  taxable?: boolean;
  /** Defaults for the forecast; an instance can override. */
  splits: BonusSplit[];
}

export interface BonusInstance {
  ruleId: string;
  year: number;
  /** The Low/Base/High pick for CIP, hundredths. */
  multiplierNum?: number | null;
  status: "planned" | "received";
  grossActual?: Money | null;
  deMinimisActual?: Money | null;
  netActual?: Money | null;
  /** When set, replaces the rule's default splits for this year. */
  splits?: BonusSplit[] | null;
}

export type LineRule = "fixed" | "pct" | "rest";

export interface BudgetLine {
  id: string;
  name: string;
  rule: LineRule;
  amount?: Money | null;
  /** A fixed line on both cutoffs: what the second cutoff takes, when it differs from `amount` (the first cutoff's). */
  amountSecond?: Money | null;
  pctBp?: number | null;
  cutoff: PayCutoff | "both";
  /** Money that comes back to this line each month, deposited in one cutoff. It adds to what that cutoff has to spend. */
  reimburse?: { amount: Money; cutoff: PayCutoff; day?: number | null } | null;
  startsOn?: YearMonth | null;
  endsOn?: YearMonth | null;
  isDraft?: boolean;
  /** Group of the line's category; lines in groups that feed savings fill the pool. */
  feedsSavings: boolean;
  /** The savings fund this line belongs to: its amount goes straight there. */
  fundId?: string | null;
  countsToDaily: boolean;
  kind: "normal" | "rto" | "rto_contingency";
  /** The budget plan the line belongs to; null or absent = the normal budget. */
  planId?: string | null;
}

export interface RaiseAllocation {
  salaryEventId: string;
  budgetLineId: string;
  mode: "amount" | "percent";
  amount?: Money | null;
  pctBp?: number | null;
}

export interface Fund {
  /** A fund fed by budget lines also takes shared savings by its rule. */
  topUp?: boolean;
  id: string;
  name: string;
  /** 1 = first. */
  priority: number;
  rule: "steps" | "cap" | "reset" | "fixed";
  /** Cap, or the hard cap for steps. null = no cap. */
  target?: Money | null;
  /** Steps: tranche sizes; the last one repeats until the hard cap. */
  tranches?: Money[] | null;
  maxPerMonth?: Money | null;
  fixedAmount?: Money | null;
  /** 1 to 12: the balance resets to zero when this month starts. */
  resetMonth?: number | null;
  linkedAccountId?: string | null;
  /** Share of a linked account, basis points, when several funds share it. */
  shareBp?: number | null;
  startBalance?: Money | null;
  archived?: boolean;
}

export interface MonthOverride {
  month: YearMonth;
  /** Fund ids in this month's priority order. Funds not listed follow in default order. */
  order?: string[] | null;
  pins?: Record<string, Money>;
  skips?: string[];
  /** Where this month's bonus savings go: null = down this month's order, "none" = nowhere, or a fund id to fill first. */
  overflow?: string | null;
}
