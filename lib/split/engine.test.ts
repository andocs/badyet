import { describe, expect, it } from "vitest";
import { allocate, billOutcome, splitShares, type Bill } from "./engine";

const people = [{ id: "me", name: "You" }, { id: "a", name: "Ana" }, { id: "b", name: "Ben" }];
const bill = (over: Partial<Bill> = {}): Bill => ({
  mode: "items", people, subtotal: 0, discounts: [], round: false,
  items: [{ name: "Pizza", price: 30_000, qty: 1, who: { me: 1, a: 1, b: 1 } }, { name: "Drink", price: 10_000, qty: 3, who: { a: 1, b: 2 } }],
  service: { type: "pct", percent: 10, on: "after" }, delivery: { amount: 0, how: "equal" }, tip: { amount: 0, how: "equal" },
  ...over,
});
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

describe("splitting a bill", () => {
  it("never loses a centavo", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    const r = splitShares(bill({ delivery: { amount: 5_000, how: "equal" } }));
    expect(sum(r.people.map((p) => p.owes))).toBe(r.total);
    expect(r.total).toBe(71_000); // 60,000 + 10% + 5,000
  });
  it("shares items by portions and adds service by what each had", () => {
    const r = splitShares(bill());
    expect(r.people.map((p) => p.base)).toEqual([10_000, 20_000, 30_000]);
    expect(r.people.map((p) => p.service)).toEqual([1_000, 2_000, 3_000]);
  });
  it("takes a flat service charge as printed", () => {
    const r = splitShares(bill({ service: { type: "amt", amount: 600 } }));
    expect(r.people.map((p) => p.service)).toEqual([100, 200, 300]);
  });
  it("gives a senior VAT exemption then 20% off", () => {
    const r = splitShares(bill({ people: [people[0]!, { ...people[1]!, senior: true }], items: [{ name: "Meal", price: 11_200, qty: 1, who: { a: 1 } }], service: { type: "amt", amount: 0 } }));
    expect(r.people[1]).toMatchObject({ vatExempt: 1_200, senior: 2_000, owes: 8_000 });
  });
  it("applies discounts to the whole bill or one person", () => {
    const all = splitShares(bill({ discounts: [{ label: "Voucher", type: "amt", value: 6_000, scope: "all" }] }));
    expect(all.people.map((p) => p.discount)).toEqual([1_000, 2_000, 3_000]);
    const one = splitShares(bill({ discounts: [{ label: "Promo", type: "pct", value: 50, scope: "a" }] }));
    expect(one.people.map((p) => p.discount)).toEqual([0, 10_000, 0]);
  });
  it("rounds others to pesos and leaves you the difference", () => {
    const r = splitShares(bill({ mode: "equal", subtotal: 10_000, round: true, service: { type: "amt", amount: 0 } }));
    expect(r.people.map((p) => p.owes)).toEqual([3_400, 3_300, 3_300]);
  });
  it("flags money nobody has", () => {
    expect(splitShares(bill({ mode: "amount", subtotal: 9_000, people: [{ ...people[0]!, amount: 1_000 }], service: { type: "amt", amount: 0 } })).unassigned).toBe(8_000);
  });
  it("records only your share and what is owed to you", () => {
    const r = splitShares(bill());
    expect(billOutcome(r)).toEqual({ mine: 11_000, owedToYou: [{ borrower: "Ben", amount: 33_000 }, { borrower: "Ana", amount: 22_000 }] });
  });
  it("shows but does not claim money when someone else paid", () => {
    const r = splitShares(bill({ people: [people[0]!, { ...people[1]!, paid: 66_000 }, people[2]!] }));
    expect(billOutcome(r).owedToYou).toEqual([]);
    expect(r.settle).toContainEqual({ from: "me", to: "a", amount: 11_000 });
  });
});
