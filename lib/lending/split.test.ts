import { describe, expect, it } from "vitest";
import { isoDate } from "@/lib/domain/dates";
import { fakeDb } from "@/lib/test/fake-db";
import { sharesOf, splitBill, splitDue } from "./split";

const BILL = "11111111-1111-1111-1111-111111111111";
const two = [{ name: "Ana", amount: "" }, { name: "Ben", amount: "" }];

const db = (over: Record<string, unknown> = {}) => ({
  transactions: [{ id: BILL, account_id: "card", occurred_at: "2026-12-08T12:00:00Z", amount: -300_000, kind: "expense", status: "confirmed", merchant: "Dinner", category_id: "wants", transfer_peer_id: null, ...over }] as Record<string, unknown>[],
  categories: [{ id: "lend", name: "Lending", archived_at: null }] as Record<string, unknown>[],
  loans: [] as Record<string, unknown>[],
  loan_events: [] as Record<string, unknown>[],
});
let n = 0;
const env = { today: isoDate("2026-12-08"), newId: () => `new-id-${n++}` };
const run = (t: ReturnType<typeof db>, rows = two) => splitBill(fakeDb(t), { txnId: BILL, rows, dueOn: "2026-12-15" }, env);

describe("shares of a bill", () => {
  it("splits equally when no amounts are typed, with the odd centavos yours", () => {
    expect(sharesOf(300_000, two)).toMatchObject({ mine: 100_000, shares: [{ amount: 100_000 }, { amount: 100_000 }] });
    expect(sharesOf(100_000, two)).toMatchObject({ mine: 33_334 });
  });
  it("takes typed amounts", () => {
    expect(sharesOf(300_000, [{ name: "Ana", amount: "1,250" }])).toMatchObject({ mine: 175_000 });
  });
  it("refuses no people, no name, a bad amount, or shares that leave nothing for you", () => {
    for (const rows of [[], [{ name: " ", amount: "" }], [{ name: "Ana", amount: "abc" }], [{ name: "Ana", amount: "3000" }]]) expect(sharesOf(300_000, rows)).toHaveProperty("error");
  });
  it("expects shares back in a week by default", () => {
    expect(splitDue(isoDate("2026-12-28"))).toBe("2027-01-04");
  });
});

describe("splitting a bill", () => {
  it("leaves only your share as spending and records the rest as owed, with the account down by the full bill", async () => {
    const t = db();
    expect(await run(t)).toEqual({ ok: true });
    expect(t.transactions[0]).toMatchObject({ amount: -100_000, kind: "expense", category_id: "wants" });
    expect(t.transactions.slice(1).every((x) => x.kind === "transfer" && x.account_id === "card" && x.occurred_at === "2026-12-08T12:00:00Z")).toBe(true);
    expect(t.transactions.reduce((s, x) => s + (x.amount as number), 0)).toBe(-300_000);
    expect(t.loans).toMatchObject([{ borrower: "Ana", amount: 100_000, txn_added: false, from_kind: "none", due_on: "2026-12-15" }, { borrower: "Ben", amount: 100_000 }]);
  });
  it("confirms a bill that was still waiting to be checked", async () => {
    const t = db({ status: "pending" });
    await run(t);
    expect(t.transactions[0]).toMatchObject({ status: "confirmed", amount: -100_000 });
  });
  it("writes nothing for money in, a move between your accounts, or one already lent", async () => {
    for (const t of [db({ amount: 300_000, kind: "income" }), db({ kind: "transfer", transfer_peer_id: "x" })]) {
      expect(await run(t)).toHaveProperty("error");
      expect(t.transactions).toHaveLength(1);
    }
    const lent = db();
    lent.loans.push({ id: "l", txn_id: BILL });
    expect(await run(lent)).toHaveProperty("error");
    expect(lent.transactions).toHaveLength(1);
  });
});
