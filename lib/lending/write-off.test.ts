import { describe, expect, it } from "vitest";
import { isoDate } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import { fakeDb } from "@/lib/test/fake-db";
import { historyRows, loanOfTxn, loanTags, writeOffEffect } from "./forms";
import { draws, fundLending, outstandingOf, sortLoans, type Loan, type LoanEvent } from "./model";
import { isWriteOffTxn, writeOffLoan, type Env } from "./write";

const LOAN = "11111111-1111-1111-1111-111111111111";
const ACC = "22222222-2222-2222-2222-222222222222";
const CAT = "33333333-3333-3333-3333-333333333333";
let n = 0;
const env: Env = { today: isoDate("2026-12-04"), newId: () => `44444444-4444-4444-4444-${String(++n).padStart(12, "0")}` };
const tables = (account: string | null = ACC) => ({
  loans: [{ id: LOAN, borrower: "Sam", amount: 1_000, lent_on: "2026-11-01", due_on: "2026-11-30", account_id: account }] as Record<string, unknown>[],
  loan_events: [{ id: "e", loan_id: LOAN, kind: "payment", amount: 300 }] as Record<string, unknown>[],
  categories: [{ id: CAT, name: "Gifts" }, { id: "55555555-5555-5555-5555-555555555555", name: "Lending" }] as Record<string, unknown>[],
  accounts: [{ id: ACC }] as Record<string, unknown>[],
  transactions: [] as Record<string, unknown>[],
});

describe("writing off a loan", () => {
  it("makes what is still owed spending, with an equal entry back so no balance moves", async () => {
    const t = tables();
    expect(await writeOffLoan(fakeDb(t), { loanId: LOAN, categoryId: CAT }, env)).toEqual({ ok: true });
    const [spent, back] = t.transactions;
    expect(spent).toMatchObject({ amount: -700, kind: "expense", category_id: CAT, account_id: ACC, status: "confirmed" });
    expect(back).toMatchObject({ amount: 700, kind: "transfer", account_id: ACC, status: "confirmed" });
    expect(t.transactions.reduce((s, x) => s + (x.amount as number), 0)).toBe(0);
    expect(t.loan_events[1]).toMatchObject({ kind: "forgive", amount: 700, txn_id: spent!.id, offset_txn_id: back!.id, on_date: "2026-12-04" });
    expect(await isWriteOffTxn(fakeDb(t), spent!.id as string)).toBe(true);
    expect(await isWriteOffTxn(fakeDb(t), back!.id as string)).toBe(true);
    expect(await writeOffLoan(fakeDb(t), { loanId: LOAN, categoryId: CAT }, env)).toEqual({ error: "Nothing is owed on that loan any more." });
  });
  it("needs a spending category, and an account for money lent as cash", async () => {
    const t = tables(null);
    expect(await writeOffLoan(fakeDb(t), { loanId: LOAN, categoryId: "55555555-5555-5555-5555-555555555555", accountId: ACC }, env)).toHaveProperty("error");
    expect(await writeOffLoan(fakeDb(t), { loanId: LOAN, categoryId: CAT }, env)).toHaveProperty("error");
    expect(t.transactions).toEqual([]);
    expect(await writeOffLoan(fakeDb(t), { loanId: LOAN, categoryId: CAT, accountId: ACC }, env)).toEqual({ ok: true });
  });
});

describe("a written-off loan", () => {
  const event = (kind: LoanEvent["kind"], amount: number, over: Partial<LoanEvent> = {}): LoanEvent => ({ id: kind, kind, on: isoDate("2026-12-04"), amount: money(amount), oldDue: null, newDue: null, note: null, accountName: null, txnId: `t-${kind}`, ...over });
  const loan = (kind: "wants" | "fund"): Loan => ({ id: "l", borrower: "Sam", amount: money(1_000), lentOn: isoDate("2026-11-01"), dueOn: isoDate("2026-11-30"), from: { kind, ref: kind === "fund" ? "f" : null, name: kind === "fund" ? "Trips" : "Wants" }, accountId: null, accountName: null, note: null, txnId: "t-lent", events: [event("forgive", 1_000, { offsetTxnId: "t-back" })] });

  it("owes nothing and is closed", () => {
    expect(outstandingOf(loan("wants"))).toBe(0);
    expect(sortLoans([loan("wants")]).paid).toHaveLength(1);
    expect(historyRows(loan("wants"))[1]).toMatchObject({ amount: null });
  });
  it("gives Wants the loan back, since the spending counts in its category instead", () => {
    expect(draws([loan("wants")], []).map((d) => d.amount)).toEqual([-1_000, 1_000]);
  });
  it("leaves a savings fund down for good", () => {
    expect(draws([loan("fund")], []).map((d) => d.amount)).toEqual([-1_000]);
    const r = fundLending([{ id: "f", linkedAccountId: null }], { f: money(5_000) }, [loan("fund")], [], isoDate("2026-12-04"));
    expect(r).toEqual({ balances: { f: 4_000 }, held: [] });
  });
  it("labels the matching entry, and does not offer the spending as a payback", () => {
    expect([...loanTags([loan("wants")])]).toEqual([["t-lent", "Lent to Sam"], ["t-back", "Loan to Sam written off"]]);
    expect(loanOfTxn([loan("wants")], "t-forgive")).toBeNull();
    expect(writeOffEffect(loan("wants").from, 1_000, "Sam", "Gifts")).toContain("Wants gets it back");
  });
});
