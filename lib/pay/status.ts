import { paydayOn, type IsoDate, type YearMonth } from "@/lib/domain/dates";
import type { PayCutoff } from "@/lib/engine/types";
import { cutoffSettingsFromPaydays } from "@/lib/engine/months";

/** A payslip is actual on and after its pay date (moved for weekends and holidays), and planned before it. */
export function isActual(month: YearMonth, cutoff: PayCutoff, today: IsoDate, paydays: { first: number; second: number }): boolean {
  return paydayOn(month, cutoff === "first" ? 1 : 2, cutoffSettingsFromPaydays(paydays.first, paydays.second)).date <= today;
}
