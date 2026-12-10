import { monthParts, type YearMonth } from "@/lib/domain/dates";
import { money, type Money } from "@/lib/domain/money";
import type { MonthPay, PayslipLine } from "@/lib/engine/payslip";
import type { MonthSalary } from "@/lib/engine/salary";

/** The month a change is first seen on a payslip: a yearly allowance waits for its pay month. */
export function firstPaidMonth(from: YearMonth, yearlyPayMonth: number | null): YearMonth {
  if (yearlyPayMonth === null) return from;
  const { year, month } = monthParts(from);
  return `${month <= yearlyPayMonth ? year : year + 1}-${String(yearlyPayMonth).padStart(2, "0")}` as YearMonth;
}

export interface CompareRow {
  label: string;
  /** Signed: deductions are negative, so each column adds up to its take-home. */
  before: number;
  after: number;
}

const lines = (p: MonthPay): PayslipLine[] => [...p.first.lines, ...p.second.lines];

/** Every line of the month's two payslips, before and after, so the table always adds up to take-home. */
export function compareRows(before: MonthPay, after: MonthPay, salaryBefore: MonthSalary, salaryAfter: MonthSalary): CompareRow[] {
  const rows = new Map<string, CompareRow & { earning: boolean }>();
  const add = (pay: MonthPay, salary: MonthSalary, side: "before" | "after") => {
    const taxed = new Set(salary.allowances.filter((a) => a.allowance.taxable).map((a) => a.allowance.name));
    for (const l of lines(pay)) {
      const label = l.source === "base_share" ? "Base pay" : l.source === "allowance" ? (taxed.has(l.label) ? "Taxed allowances" : "Allowances") : l.source === "one_off" ? "One-off" : l.label;
      const key = `${l.kind}|${label}`;
      const row = rows.get(key) ?? { label, before: 0, after: 0, earning: l.kind === "earning" };
      row[side] += l.kind === "earning" ? l.amount : -l.amount;
      rows.set(key, row);
    }
  };
  add(before, salaryBefore, "before");
  add(after, salaryAfter, "after");
  return [...rows.values()]
    .filter((r) => r.before !== 0 || r.after !== 0)
    .sort((a, b) => Number(b.earning) - Number(a.earning))
    .map(({ label, before: b, after: a }) => ({ label, before: b, after: a }));
}

/** The income tax the two payslips actually show (a typed or corrected amount counts). */
export const taxOnSlips = (p: MonthPay): Money => money(lines(p).filter((l) => l.source === "income_tax").reduce((t, l) => t + l.amount, 0));

/** The month's contributions as the payslips show them. */
export function contributionsOnSlips(p: MonthPay): { label: string; amount: Money }[] {
  const wanted: [string, string][] = [["sss", "SSS"], ["philhealth", "PhilHealth"], ["pagibig", "Pag-IBIG"], ["penboost", "SSS PenBoost"]];
  return wanted
    .map(([source, label]) => ({ label, amount: money(lines(p).filter((l) => l.source === source).reduce((t, l) => t + l.amount, 0)) }))
    .filter((c) => c.amount > 0);
}
