import { describe, expect, it } from "vitest";
import { loadBudget } from "@/lib/budget/load";
import { loadFundCards } from "@/lib/funds/cards";
import { loadFunds } from "@/lib/funds/load";
import { loadNow } from "@/lib/now/load";
import { loadSalary } from "@/lib/salary/load";
import { countRounds } from "./rounds";

const tables = {
  salary_events: [{ id: "e", effective_month: "2026-01-01", kind: "start", new_base: 5_000_000, pct_bp: null, allowance_id: null, one_off_amount: null, one_off_taxable: null, status: "actual" }],
  budget_lines_v2: [{ id: "l", category_id: "c", name: "Line", rule: "fixed", amount: 100, pct_bp: null, amount_second: null, reimburse_amount: null, reimburse_cutoff: null, reimburse_day: null, cutoff: "both", account_id: null, starts_on: null, ends_on: null, is_draft: false, sort: 1, counts_to_daily: false, kind: "normal" }],
  accounts: [{ id: "a", name: "Bank" }],
  categories: [{ id: "c", name: "Cat", color: null, group_id: "g" }],
  category_groups: [{ id: "g", name: "Essentials", feeds_savings: false, sort: 1 }],
  balance_anchors: [{ account_id: "a", as_of: "2026-01-01T00:00:00Z", amount: 0 }],
};

// Each round is a trip to the server, which on a slow connection takes seconds. A screen gives up after a while, so a loader that
// asks for things one after another stops loading at all. Ask together; only a request that needs an earlier answer may wait.
describe("how many trips to the server each screen waits through", () => {
  const screens: [string, number, (c: never) => Promise<unknown>][] = [
    ["salary", 1, (c) => loadSalary(c)],
    ["budget", 2, (c) => loadBudget(c)],
    ["funds and forecast", 2, (c) => loadFunds(c)],
    ["now", 3, (c) => loadNow(c)],
    ["budget with the funds to pick from", 2, (c) => Promise.all([loadBudget(c), loadFundCards(c)])],
  ];
  it.each(screens)("%s: at most %i", async (_name, most, load) => {
    const db = countRounds(tables);
    await load(db.client as never);
    expect(db.rounds()).toBeLessThanOrEqual(most);
  });
});
