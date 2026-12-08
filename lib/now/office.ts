import type { SupabaseClient } from "@supabase/supabase-js";
import { loadBudget } from "@/lib/budget/load";
import { poolFunding } from "@/lib/budget/pool-funding";
import { normalContingency,poolBalanceNow, poolExcess, settledDays } from "@/lib/budget/pools";
import { cutoffOfficeDays, settleRows } from "@/lib/budget/rto";
import { buildBudgetScreen } from "@/lib/budget/screen";
import { money } from "@/lib/domain/money";
import { rtoDayBudget } from "@/lib/engine/budget";
import { usualOfficeDays } from "@/lib/engine/months";
import type { OfficeToSettle } from "./reminder-items";

/** The office days still to settle and the contingency excess, worked out the same way as the Budget page's card. */
export async function loadOfficeToSettle(supabase: SupabaseClient): Promise<OfficeToSettle> {
  const data = await loadBudget(supabase);
  const run = buildBudgetScreen(data, { fut: false }).nowRun;
  if (!run) return { days: [], excess: money(0) };
  const cutoff = data.period.which === 1 ? "first" : "second";
  const period = { start: data.period.start, end: data.period.end };
  const rows = settleRows({
    days: cutoffOfficeDays(period, data.officeDays, data.overrides),
    spendByDay: data.spendByDay,
    dayBudget: rtoDayBudget(run.budget.rtoTotal[cutoff], usualOfficeDays(period, data.officeDays)),
    settledDays: new Set(settledDays(data.pools).keys()),
    today: data.today,
  }).filter((r) => !r.settled);
  const line = normalContingency(data.lines);
  const pool = line ? data.pools.find((p) => p.lineId === line.id) : undefined;
  const excess = pool ? poolExcess(poolBalanceNow({ funded: poolFunding(data).funded(pool.lineId, pool.createdOn), entries: pool.entries }), pool.keepUpTo) : money(0);
  return { days: rows.map((r) => ({ date: r.date, spent: r.spent, budget: r.budget, diff: r.diff, skipped: r.skipped })), excess };
}
