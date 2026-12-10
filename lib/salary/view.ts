import { firstPaidMonth } from "./preview";
import { payForMonth } from "@/lib/engine/projection";
import type { YearMonth } from "@/lib/domain/dates";
import { addMonths, monthParts } from "@/lib/domain/dates";
import { sub, sum, ZERO, type Money } from "@/lib/domain/money";
import { planBonuses, type BonusPayment } from "@/lib/engine/bonus";
import { monthRange } from "@/lib/engine/months";
import { buildMonthPay, type MonthPay, type PayslipTemplate } from "@/lib/engine/payslip";
import { resolveSalaryTimeline, type MonthSalary } from "@/lib/engine/salary";
import type { Allowance, Assumptions, BonusInstance, BonusRule, PaySettings, SalaryEvent } from "@/lib/engine/types";

/** Everything the salary screens compute from. All of it is plain data, so it can run on the server or in the browser. */
export interface SalaryInput {
  events: readonly SalaryEvent[];
  allowances: readonly Allowance[];
  assumptions: Assumptions;
  settings: PaySettings;
  templates: readonly PayslipTemplate[];
  bonusRules: readonly BonusRule[];
  bonusInstances: readonly BonusInstance[];
}

export interface RegularMonth {
  month: YearMonth;
  salary: MonthSalary;
  /** Regular pay only: no bonuses. */
  pay: MonthPay;
}

export function salaryAt(input: SalaryInput, month: YearMonth, includeExpected = true): MonthSalary {
  return resolveSalaryTimeline(input.events, input.allowances, input.assumptions, [month], { includeExpected })[0]!;
}

/** Regular pay (no bonuses) for a run of months, for the chart and the year table. */
export function regularRange(input: SalaryInput, start: YearMonth, count: number, includeExpected = true): RegularMonth[] {
  return monthRange(start, count).map((month) => {
    const salary = salaryAt(input, month, includeExpected);
    return { month, salary, pay: payForMonth(input, month, { includeExpected, withBonuses: false }) };
  });
}

export interface EventRow {
  event: SalaryEvent;
  /** Change in monthly take-home from the month before the event; null for the start event and one-offs. */
  delta: Money | null;
  per: "month" | "year";
}

/**
 * Each event with what it alone adds to take-home: the month it is first paid, with it and without it. Comparing with the month
 * before would count everything else that changed then (the whole salary, in its first month).
 */
export function eventRows(input: SalaryInput): EventRow[] {
  return [...input.events]
    .sort((a, b) => a.effectiveMonth.localeCompare(b.effectiveMonth) || a.id.localeCompare(b.id))
    .map((event) => {
      if (event.kind === "start" || event.kind === "adjustment") return { event, delta: null, per: "month" as const };
      const allowance = event.kind === "allowance" ? input.allowances.find((x) => x.id === event.allowanceId) : undefined;
      const yearly = allowance?.frequency === "yearly";
      const month = firstPaidMonth(event.effectiveMonth, yearly ? (allowance!.payMonth ?? 1) : null);
      const without = { ...input, events: input.events.filter((e) => e.id !== event.id), allowances: input.allowances.filter((x) => x !== allowance) };
      const pay = (i: SalaryInput) => payForMonth(i, month, { includeExpected: true, withBonuses: false }).takeHome;
      return { event, delta: sub(pay(input), pay(without)), per: yearly ? ("year" as const) : ("month" as const) };
    });
}

export interface YearRow {
  year: number;
  /** December of the year. */
  base: Money;
  allowances: Money;
  contributions: Money;
  tax: Money;
  first: Money;
  second: Money;
  /** Bonuses paid that year, after tax. */
  bonusNet: Money;
  assumed: boolean;
}

/** One row a year, from December's regular payslip (the year's last month), plus the bonuses paid that year. */
export function yearRows(input: SalaryInput, years: readonly number[]): YearRow[] {
  return years.map((year) => {
    const dec = `${year}-12` as YearMonth;
    const salary = salaryAt(input, dec);
    const pay = payForMonth(input, dec, { includeExpected: true, withBonuses: false });
    const months = monthRange(`${year}-01` as YearMonth, 12);
    const bonuses: BonusPayment[] = planBonuses(input.bonusRules, input.bonusInstances, (m) => salaryAt(input, m), input.settings, input.assumptions, months, input.templates);
    return {
      year,
      base: salary.base,
      allowances: sum(salary.allowances.filter((a) => a.allowance.frequency === "monthly").map((a) => a.amount)),
      contributions: sum([pay.sss, pay.philhealth, pay.pagibig]),
      tax: pay.tax,
      first: pay.first.takeHome,
      second: pay.second.takeHome,
      bonusNet: sum(bonuses.map((b) => b.net)),
      assumed: salary.assumed,
    };
  });
}

export interface Effect {
  /** Change in take-home per month from the effective month, regular pay. */
  perMonth: Money;
  /** Total change in take-home over the next `months` months, bonuses included. */
  total: Money;
  /** Of that, the part that comes from bonuses (the 13th month and CIP follow base pay). */
  bonusPart: Money;
}

/** What adding an event does: per month, and over the next five years, comparing the input with and without it. */
export function eventEffect(before: SalaryInput, after: SalaryInput, from: YearMonth, months = 60): Effect {
  const range = monthRange(from, months);
  const total = (input: SalaryInput) => {
    const salaryOf = (m: YearMonth) => salaryAt(input, m);
    const bonuses = planBonuses(input.bonusRules, input.bonusInstances, salaryOf, input.settings, input.assumptions, range, input.templates);
    const regular = sum(range.map((m) => payForMonth(input, m, { includeExpected: true, withBonuses: false }).takeHome));
    return { regular, bonus: sum(bonuses.map((b) => b.net)) };
  };
  const a = total(after);
  const b = total(before);
  const pay = (i: SalaryInput) => payForMonth(i, from, { includeExpected: true, withBonuses: false }).takeHome;
  return { perMonth: sub(pay(after), pay(before)), total: sub((a.regular + a.bonus) as Money, (b.regular + b.bonus) as Money), bonusPart: sub(a.bonus, b.bonus) };
}

export const zero = ZERO;
export const yearOf = (m: YearMonth): number => monthParts(m).year;
