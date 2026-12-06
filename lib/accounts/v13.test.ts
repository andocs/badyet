import { describe, expect, it } from "vitest";
import { money } from "@/lib/domain/money";
import { ACCOUNT_COLORS, anchorAmount, cardView, creditAvailable, creditOwed, parseAccountEdit, parseNewAccount } from "./v13";

const ok = (input: Record<string, string>) => {
  const r = parseNewAccount(input);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const err = (input: Record<string, string>) => {
  const r = parseNewAccount(input);
  return r.ok ? null : r.error;
};

describe("parseNewAccount", () => {
  it("accepts a simple account and defaults the colour and opening balance", () => {
    expect(ok({ name: " GCash ", kind: "ewallet" })).toMatchObject({ name: "GCash", kind: "ewallet", opening: 0, color: "#2F5BD7", last4: null, creditLimit: null });
  });

  it("reads the opening amount in pesos", () => {
    expect(ok({ name: "BPI", kind: "debit", opening: "21,430.88", last4: "4821" })).toMatchObject({ opening: 2143088, last4: "4821" });
  });

  it("only keeps card details for credit accounts", () => {
    expect(ok({ name: "Card", kind: "credit", creditLimit: "50000", statementDay: "5", dueDay: "25" })).toMatchObject({ creditLimit: 5_000_000, statementDay: 5, dueDay: 25 });
    expect(ok({ name: "Cash", kind: "cash", creditLimit: "50000", statementDay: "5" })).toMatchObject({ creditLimit: null, statementDay: null });
  });

  it("rejects bad input with a plain message", () => {
    expect(err({ name: "", kind: "debit" })).toMatch(/name/);
    expect(err({ name: "x".repeat(31), kind: "debit" })).toMatch(/name/);
    expect(err({ name: "A", kind: "piggy" })).toMatch(/kind/);
    expect(err({ name: "A", kind: "debit", last4: "1234567890123456" })).toMatch(/four digits/);
    expect(err({ name: "A", kind: "debit", opening: "-5" })).toMatch(/amount/);
    expect(err({ name: "A", kind: "credit", statementDay: "32" })).toMatch(/1 to 31/);
    expect(err({ name: "A", kind: "credit", creditLimit: "abc" })).toMatch(/limit/);
  });
});

describe("credit helpers", () => {
  it("stores what you owe as a negative position and reads it back", () => {
    expect(anchorAmount("credit", money(12_000))).toBe(-12_000);
    expect(anchorAmount("debit", money(12_000))).toBe(12_000);
    expect(creditOwed(money(-12_000))).toBe(12_000);
    expect(creditOwed(money(500))).toBe(0);
    expect(creditAvailable(money(-12_000), money(50_000))).toBe(38_000);
    expect(creditAvailable(money(-60_000), money(50_000))).toBe(0);
    expect(creditAvailable(money(-1), null)).toBeNull();
  });
});

describe("parseAccountEdit", () => {
  it("trims, keeps the bank name and last four, and falls back to a palette colour", () => {
    const r = parseAccountEdit({ name: " Main ", institution: " BPI ", last4: "1234", color: "#087A5A" });
    expect(r).toEqual({ ok: true, value: { name: "Main", institution: "BPI", last4: "1234", color: "#087A5A" } });
    const odd = parseAccountEdit({ name: "A", color: "red" });
    expect(odd.ok && odd.value.color).toBe(ACCOUNT_COLORS[0]);
  });
  it("rejects an empty or long name and a full card number", () => {
    expect(parseAccountEdit({ name: " " }).ok).toBe(false);
    expect(parseAccountEdit({ name: "x".repeat(31) }).ok).toBe(false);
    expect(parseAccountEdit({ name: "A", last4: "1234567" }).ok).toBe(false);
    expect(parseAccountEdit({ name: "A", institution: "x".repeat(41) }).ok).toBe(false);
  });
});

describe("a card shown as what you owe", () => {
  it("turns the lines around so a payment brings what is owed down", () => {
    const card = cardView("credit", money(-3_000), money(10_000));
    expect(card).toMatchObject({ owed: true, figure: 3_000, available: 7_000, word: { last: "Owed at last check", now: "Owed now" } });
    // From owing 5,000, a payment into the card (+2,000 on its position) is 2,000 off what is owed.
    expect([-5_000, 2_000, -3_000].map((x) => card.flip(money(x)))).toEqual([5_000, -2_000, 3_000]);
  });
  it("leaves every other account as it is", () => {
    const wallet = cardView("ewallet", money(3_000));
    expect(wallet).toMatchObject({ owed: false, figure: 3_000, available: null, word: { now: "Balance now" } });
    expect(wallet.flip(money(500))).toBe(500);
  });
});
