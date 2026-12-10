import type { YearMonth } from "@/lib/domain/dates";
import { monthParts } from "@/lib/domain/dates";
import { money, type Money } from "@/lib/domain/money";
import { cutoffWithholding } from "@/lib/pay/withholding";
import type { BonusPayment } from "./bonus";
import { buildMonthPay, type ChainCutoff, type PayslipTemplate } from "./payslip";
import type { MonthSalary } from "./salary";
import type { PayCutoff, PaySettings } from "./types";

export type { ChainCutoff };

export interface RegularTax {
  /** Income tax on each cutoff's regular pay (before one-time amounts), from the cumulative chain. */
  first: Money;
  second: Money;
  chain: { first: ChainCutoff; second: ChainCutoff };
  /** December's year-end line, set on the last cutoff of the year only: positive = more tax, negative = back to you. */
  birAdjustment: Money | null;
}

/**
 * Regular income tax for each cutoff from January, one cutoff after another (lib/pay/withholding). `months` must run from January with
 * no gaps. `bonuses` are the bonuses paid in those months, so their taxable part joins the month they are paid.
 */
export function regularTaxSeries(salaryOf: (m: YearMonth) => MonthSalary, settings: PaySettings, templates: readonly PayslipTemplate[], months: readonly YearMonth[], bonuses: readonly BonusPayment[]): Map<YearMonth, RegularTax> {
  const out = new Map<YearMonth, RegularTax>();
  let year = 0;
  let ytdTaxable = 0;
  let ytdTax = 0;
  for (const m of months) {
    const { year: y, month } = monthParts(m);
    if (y !== year) {
      year = y;
      ytdTaxable = 0;
      ytdTax = 0;
    }
    const correction = (cutoff: PayCutoff): number | null => {
      const edit = (settings.monthEdits ?? []).find((e) => e.month === m && e.cutoff === cutoff && e.source === "income_tax");
      if (edit) return edit.amount === null ? null : Number(edit.amount) / 100;
      const override = cutoff === "first" ? settings.taxOverrideFirst : settings.taxOverrideSecond;
      return override === null || override === undefined ? null : Number(override) / 100;
    };
    const pay = buildMonthPay(salaryOf(m), settings, bonuses.filter((b) => b.month === m), templates);
    const chain = {} as { first: ChainCutoff; second: ChainCutoff };
    const tax: RegularTax = { first: 0 as Money, second: 0 as Money, chain, birAdjustment: null };
    for (const cutoff of ["first", "second"] as const) {
      const n = (month - 1) * 2 + (cutoff === "first" ? 1 : 2);
      const fixed = correction(cutoff);
      const r = cutoffWithholding({ year: y, n, priorYtdTaxable: ytdTaxable, priorYtdTax: ytdTax, currentTaxable: Number(cutoff === "first" ? pay.taxableFirst : pay.taxableSecond) / 100, ...(fixed !== null ? { actualWithheld: fixed } : {}) });
      if (r.warning) console.warn(`[withholding] ${m} ${cutoff}: ${r.warning}`);
      chain[cutoff] = { n, ytdTaxable: money(Math.round(r.ytdTaxable * 100)), ytdTaxDue: money(Math.round(r.ytdTaxDue * 100)), priorWithheld: money(Math.round(ytdTax * 100)), actual: fixed !== null, ...(r.warning ? { warning: r.warning } : {}) };
      ytdTaxable = r.ytdTaxable;
      ytdTax = r.ytdWithheld;
      tax[cutoff] = money(Math.round(r.taxThisCutoff * 100));
      if (r.birAdjustment !== undefined) tax.birAdjustment = money(Math.round(r.birAdjustment * 100));
    }
    out.set(m, tax);
  }
  return out;
}
