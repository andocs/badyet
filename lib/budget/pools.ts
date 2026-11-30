import { periodFor, addMonths, monthOf, type CutoffSettings, type IsoDate } from "@/lib/domain/dates";
import { money, type Money } from "@/lib/domain/money";
import { poolBalance, type PoolEntryKind, type PoolEntrySpec } from "@/lib/engine/budget";

/** How many cutoffs the pool has been funded for: every cutoff that overlaps the time from `createdOn` to `today`, the current one included. */
export function fundedCutoffs(createdOn: IsoDate, today: IsoDate, settings: CutoffSettings): number {
  let count = 0;
  for (let m = addMonths(monthOf(createdOn), -1); m <= monthOf(today); m = addMonths(m, 1)) {
    for (const which of [1, 2] as const) {
      const p = periodFor(m, which, settings);
      if (p.end >= createdOn && p.start <= today) count += 1;
    }
  }
  return count;
}

/** A pool's balance: what its budget line has put in each cutoff, plus its entries. Never stored. */
export function poolBalanceNow(input: { createdOn: IsoDate; today: IsoDate; settings: CutoffSettings; perCutoff: Money; entries: readonly PoolEntrySpec[] }): Money {
  const funded = money(fundedCutoffs(input.createdOn, input.today, input.settings) * input.perCutoff);
  return money(funded + poolBalance(input.entries));
}

/** Money above the pool's "keep up to" level, if it has one. */
export function poolExcess(balance: Money, keepUpTo: Money | null): Money {
  return keepUpTo === null ? money(0) : money(Math.max(0, balance - keepUpTo));
}

/*
 * A second budget (a plan) is a full copy of the lines, contingency line included, while each pool stays attached to the line in your
 * normal budget. These find the right one of the two, so settled days and pool money read the same whichever budget is in force.
 */
export interface PoolLine {
  id: string;
  name: string;
  categoryId: string;
  kind: "normal" | "rto" | "rto_contingency";
  planId?: string | null;
}

const SETTLE: Partial<Record<PoolEntryKind, string>> = { settle_to_pool: "contingency pool", settle_to_wants: "Wants", settle_to_savings: "savings", over_from_wants: "Wants", over_from_excess: "contingency excess" };

/** The office days already settled, and where each one's money went. Every pool counts: a day is settled once, whichever budget you look at. */
export function settledDays(pools: readonly { entries: readonly { kind: PoolEntryKind; occurredOn: IsoDate }[] }[]): Map<IsoDate, string> {
  const out = new Map<IsoDate, string>();
  for (const pool of pools) for (const e of pool.entries) {
    const where = SETTLE[e.kind];
    if (where) out.set(e.occurredOn, where);
  }
  return out;
}

/** The normal budget's contingency line: the one office-day money is saved against. */
export const normalContingency = <T extends PoolLine>(lines: readonly T[]): T | null => lines.find((l) => l.kind === "rto_contingency" && !l.planId) ?? null;

/**
 * The line that stands for `lineId` in a budget (`planId`, null = normal): the contingency line there, or the copy with the same name
 * and category. The line itself when that budget has no such copy.
 */
export function lineInBudget<T extends PoolLine>(lines: readonly T[], lineId: string | null, planId: string | null): T | null {
  const line = lines.find((l) => l.id === lineId);
  if (!line) return null;
  const there = lines.filter((l) => (l.planId ?? null) === planId);
  const copy = line.kind === "rto_contingency" ? there.find((l) => l.kind === "rto_contingency") : there.find((l) => l.name === line.name && l.categoryId === line.categoryId);
  return copy ?? line;
}
