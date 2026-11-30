import { describe, expect, it } from "vitest";
import { isoDate } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import { lineInBudget, normalContingency, settledDays, type PoolLine } from "./pools";

const line = (id: string, kind: PoolLine["kind"], planId: string | null = null, name = id): PoolLine => ({ id, name, categoryId: "c", kind, planId });
// The copy comes first, as the database may return it when two lines share a sort order.
const lines = [line("cont-copy", "rto_contingency", "second", "Contingency"), line("cont", "rto_contingency", null, "Contingency"), line("car", "normal", null, "Car"), line("car-copy", "normal", "second", "Car")];

describe("office days with a second budget", () => {
  it("saves against the normal budget's contingency line, whichever order the lines come in", () => {
    expect(normalContingency(lines)?.id).toBe("cont");
  });

  it("stays settled: the entry is found whichever budget is in force", () => {
    const day = isoDate("2026-11-24");
    const pools = [{ entries: [{ kind: "settle_to_wants" as const, occurredOn: day, amount: money(100) }] }, { entries: [{ kind: "fund" as const, occurredOn: isoDate("2026-11-25") }] }];
    expect(settledDays(pools).get(day)).toBe("Wants");
    expect(settledDays(pools).size).toBe(1);
  });

  it("funds a pool from its line's copy in the budget in force", () => {
    expect(lineInBudget(lines, "cont", "second")?.id).toBe("cont-copy");
    expect(lineInBudget(lines, "car", "second")?.id).toBe("car-copy");
    expect(lineInBudget(lines, "cont", null)?.id).toBe("cont");
    expect(lineInBudget(lines, "car", "no-such-budget")?.id).toBe("car");
    expect(lineInBudget(lines, null, "second")).toBeNull();
  });
});
