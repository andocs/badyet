import { addMonths, monthOf, periodFor } from "@/lib/domain/dates";
import { money, ZERO, type Money } from "@/lib/domain/money";
import { cutoffSettingsFromPaydays, monthRange } from "@/lib/engine/months";
import { runProjection } from "@/lib/engine/projection";
import type { BudgetData } from "./load";
import { planFor } from "./plans";
import { lineInBudget } from "./pools";

/**
 * What each cutoff has put into the pools: added up cutoff by cutoff, each at what its line was worth then, in the budget that was in
 * force then. So a line funded on one cutoff only, a salary change or a second budget changes the cutoffs it applies to and no others.
 * A change to a line's own amount still applies to its past cutoffs, since lines keep no history.
 */
export function poolFunding(data: Pick<BudgetData, "salary" | "lines" | "plans" | "allocations" | "pools" | "paydays" | "today" | "period">) {
  const settings = cutoffSettingsFromPaydays(data.paydays.first, data.paydays.second);
  // The budget months from the oldest pool to now. A cutoff can start in the month before the day it covers.
  const oldest = data.pools.map((p) => p.createdOn).sort()[0] ?? data.today;
  const start = addMonths(monthOf(oldest), -1);
  let count = 1;
  while (addMonths(start, count - 1) < data.period.month) count += 1;
  const months = monthRange(start, count);
  const hasStart = data.salary.input.events.some((e) => e.kind === "start");
  const run = hasStart
    ? runProjection({ start, months: count, ...data.salary.input, bonusRules: [], bonusInstances: [], lines: data.lines, allocations: data.allocations, funds: [], fundStart: {}, plans: data.plans }, { includeExpected: false })
    : [];
  const budgetOf = new Map(run.map((m) => [m.month, m.budget]));

  return {
    /** Everything the pool's line has put in, from the day the pool was made to the cutoff today falls in. */
    funded(lineId: string | null, createdOn: BudgetData["today"]): Money {
      if (!lineId) return ZERO;
      let total = 0;
      for (const month of months) {
        for (const which of [1, 2] as const) {
          const period = periodFor(month, which, settings);
          if (period.end < createdOn || period.start > data.today) continue;
          const cutoff = which === 1 ? "first" : "second";
          const line = lineInBudget(data.lines, lineId, planFor(data.plans, month, cutoff));
          total += budgetOf.get(month)?.lines.find((l) => l.lineId === line?.id)?.[cutoff] ?? 0;
        }
      }
      return money(total);
    },
  };
}
