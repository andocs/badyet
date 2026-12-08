import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cardQuickAmounts, dateShortcuts, moneyRank, shownAfter, splitMoneyApps } from "./popups";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

describe("date shortcuts", () => {
  it("offers days around today", () => {
    expect(dateShortcuts("2027-03-01").map((s) => s.value)).toEqual(["2027-03-01", "2027-02-28", "2027-03-02"]);
  });
  it("looks ahead or back with the allowed range", () => {
    expect(dateShortcuts("2027-03-01", "2027-03-01").map((s) => s.label)).toEqual(["Today", "Tomorrow", "In 1 week"]);
    expect(dateShortcuts("2027-03-01", undefined, "2027-03-01").map((s) => s.label)).toEqual(["Today", "Yesterday", "1 week ago"]);
  });
});

describe("pick apps", () => {
  const app = (pkg: string, label: string | null = null) => ({ package: pkg, label });
  it("puts banks, then wallets, then delivery, before the rest", () => {
    const { money, other } = splitMoneyApps([app("com.example.game"), app("com.grabtaxi.passenger"), app("com.globe.gcash.android"), app("com.bpi.ng.app"), app("com.example.notes")]);
    expect(money.map((a) => a.package)).toEqual(["com.bpi.ng.app", "com.globe.gcash.android", "com.grabtaxi.passenger"]);
    expect(other.map((a) => a.package)).toEqual(["com.example.game", "com.example.notes"]);
  });
  it("reads the label too", () => {
    expect(moneyRank(app("com.example.x", "Some Bank"))).toBe(0);
    expect(moneyRank(app("com.example.x", "Photos"))).toBeNull();
  });
});

describe("move money", () => {
  it("offers the statement and everything owed", () => {
    expect(cardQuickAmounts(1_500, 900)).toEqual([{ label: "Statement", amount: 900 }, { label: "All", amount: 1_500 }]);
    expect(cardQuickAmounts(900, 900)).toEqual([{ label: "All", amount: 900 }]);
    expect(cardQuickAmounts(0, null)).toEqual([]);
  });
  it("shows both balances after", () => {
    expect(shownAfter("debit", 10_000, -3_000)).toBe(7_000);
    expect(shownAfter("credit", -5_000, 3_000)).toBe(2_000);
  });
});

describe("feedback on the web screens", () => {
  it("has a loading skeleton for each page", () => {
    for (const p of ["", "inbox/", "budget/", "funds/", "installments/", "lending/", "pay/", "forecast/", "rules/", "settings/"]) {
      expect(read(`app/(v13)/${p}loading.tsx`)).toContain("Skel");
    }
  });
  it("confirms before archiving a fund and removing a loan", () => {
    expect(read("components/v13/funds/manager.tsx")).toMatch(/await ask\(\{ title: `Archive/);
    expect(read("components/v13/lending/manager.tsx")).toMatch(/await ask\(\{ title: `Remove the loan/);
  });
  it("shows a progress state for actions that write many rows", () => {
    for (const f of ["budget/side-cards", "funds/override", "bonuses/card", "form-dialog"]) expect(read(`components/v13/${f}.tsx`)).toContain("<Progress");
  });
  it("toasts after pay checklist actions", () => {
    expect(read("components/v13/pay-checklist.tsx")).toContain("toast(");
  });
});
