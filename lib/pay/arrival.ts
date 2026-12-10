import type { YearMonth } from "@/lib/domain/dates";
import type { Money } from "@/lib/domain/money";
import { runProjection } from "@/lib/engine/projection";
import type { PayCutoff } from "@/lib/engine/types";
import type { SalaryInput } from "@/lib/salary/view";

/** What should land on a payday: that cutoff's payslip as the builder shows it, with its layout and any bonus paid with it. */
export function arrivalTakeHome(salary: SalaryInput, month: YearMonth, cutoff: PayCutoff): Money {
  const [run] = runProjection({ ...salary, start: month, months: 1, lines: [], funds: [], fundStart: {}, yearTax: true }, { includeExpected: false });
  return run!.pay[cutoff].takeHome;
}
