import { describe, expect, it } from "vitest";
import { addPerson, checkDraft, newDraft, preview, removePerson, summaryText, toBill, type BillDraft } from "./draft";

// Made-up names and amounts.
const TODAY = "2026-12-08";
const draft = (change: Partial<BillDraft> = {}): BillDraft => {
  const d = addPerson(newDraft(TODAY), "Ben");
  d.people[1]!.name = "Ana";
  return { ...d, ...change };
};
const items = (change: Partial<BillDraft> = {}) =>
  draft({
    mode: "items",
    items: [
      { name: "Pizza", price: "600", qty: 1, who: { p1: 1, p2: 1, p3: 1 } },
      { name: "Drinks", price: "100", qty: 3, who: { p2: 1, p3: 2 } },
    ],
    ...change,
  });

describe("bill draft", () => {
  it("starts with you and one other, due in a week", () => {
    const d = newDraft(TODAY);
    expect(d.people.map((p) => p.name)).toEqual(["You", "Guest 1"]);
    expect(d.dueOn).toBe("2026-12-15");
    expect(d.mode).toBe("equal");
  });

  it("splits equally: you paid it all, the others owe you", () => {
    expect(checkDraft(draft(), 90_000, TODAY)).toEqual({ ok: true, paidByYou: 90_000, rows: [{ name: "Ana", amount: "300.00" }, { name: "Ben", amount: "300.00" }], dueOn: "2026-12-15" });
  });

  it("adds no charges outside By item", () => {
    const bill = toBill(draft({ servicePercent: 10, delivery: "50", tip: "20", discounts: [{ label: "Voucher", type: "amt", value: "100", scope: "all" }] }), 90_000);
    expect(bill.service).toEqual({ type: "amt", amount: 0 });
    expect(bill.delivery.amount + bill.tip.amount).toBe(0);
    expect(bill.discounts).toEqual([]);
  });

  it("splits by shares, percent and amount", () => {
    const shares = draft({ mode: "shares" });
    shares.people[1]!.shares = 2;
    expect(checkDraft(shares, 40_000, TODAY)).toMatchObject({ rows: [{ name: "Ana", amount: "200.00" }, { name: "Ben", amount: "100.00" }] });
    const percent = draft({ mode: "percent" });
    ["50", "30", "20"].forEach((v, i) => (percent.people[i]!.percent = v));
    expect(checkDraft(percent, 100_000, TODAY)).toMatchObject({ rows: [{ name: "Ana", amount: "300.00" }, { name: "Ben", amount: "200.00" }] });
    const amount = draft({ mode: "amount" });
    ["500", "300", "100"].forEach((v, i) => (amount.people[i]!.amount = v));
    expect(checkDraft(amount, 100_000, TODAY)).toEqual({ error: "₱100.00 is not assigned to anyone." });
  });

  it("works items, service, delivery, tip and discounts out", () => {
    const d = items({ servicePercent: 10, delivery: "30", discounts: [{ label: "Voucher", type: "amt", value: "90", scope: "all" }] });
    const total = preview(d, 0).result.total;
    expect(total).toBe(90_000 - 9_000 + 8_100 + 3_000);
    expect(checkDraft(d, total, TODAY)).toMatchObject({ ok: true, paidByYou: total });
  });

  it("refuses items that do not match the amount, or that nobody had", () => {
    expect(checkDraft(items(), 100_000, TODAY)).toEqual({ error: "Items and charges come to ₱900.00; the amount above is ₱1,000.00." });
    const d = items();
    d.items[1]!.who = {};
    expect(checkDraft(d, 90_000, TODAY)).toEqual({ error: "₱300.00 is not assigned to anyone." });
  });

  it("records only what you paid, and does not track people you owe", () => {
    const d = draft();
    d.people[1]!.paid = "900";
    // Ana paid everything but 0: you put in nothing.
    expect(checkDraft(d, 90_000, TODAY)).toEqual({ error: "You paid nothing on this bill, so there is nothing to record." });
    d.people[1]!.paid = "800";
    expect(checkDraft(d, 90_000, TODAY)).toMatchObject({ paidByYou: 10_000, rows: [] });
    d.people[1]!.paid = "400";
    const some = preview(d, 90_000);
    expect(some.spending).toBe(30_000);
    expect(checkDraft(d, 90_000, TODAY)).toMatchObject({ paidByYou: 50_000, rows: [{ name: "Ben", amount: "200.00" }] });
  });

  it("refuses a bad split before anything is written", () => {
    const unnamed = draft();
    unnamed.people[2]!.name = " ";
    expect(checkDraft(unnamed, 90_000, TODAY)).toEqual({ error: "Name each person you are splitting with." });
    const typo = draft();
    typo.people[1]!.paid = "abc";
    expect(checkDraft(typo, 90_000, TODAY)).toHaveProperty("error");
    expect(checkDraft(draft(), 0, TODAY)).toHaveProperty("error");
    expect(checkDraft(draft({ dueOn: "2026-12-01" }), 90_000, TODAY)).toHaveProperty("error");
  });

  it("forgets a removed person's portions and discounts", () => {
    const d = removePerson(items({ discounts: [{ label: "Voucher", type: "amt", value: "10", scope: "p3" }] }), "p3");
    expect(d.people.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(d.items[1]!.who).toEqual({ p2: 1 });
    expect(d.discounts[0]!.scope).toBe("all");
    expect(removePerson(d, "p1")).toBe(d);
  });

  it("writes a summary to send", () => {
    expect(summaryText(draft(), 90_000)).toBe("Bill: ₱900.00\nMe: ₱300.00\nAna: ₱300.00\nBen: ₱300.00\nAna pays me ₱300.00\nBen pays me ₱300.00");
  });
});
