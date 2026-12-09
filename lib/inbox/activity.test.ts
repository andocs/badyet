import { describe, expect, it } from "vitest";
import { isoDate } from "@/lib/domain/dates";
import { blockedWords, confirmWords, dateName, dateRange, dayName, dayTotals, filterQuery, likeText, manilaBounds, pageOfRows, parseFilter, personIds } from "./activity";

const paydays = { first: 10, second: 25 };
const today = isoDate("2026-03-12");
const id = "11111111-1111-1111-1111-111111111111";

describe("parseFilter and filterQuery", () => {
  it("starts empty on page 1", () => {
    expect(parseFilter({})).toEqual({ q: "", date: "", account: "", category: "", page: 1 });
    expect(filterQuery(parseFilter({}))).toBe("");
  });
  it("keeps real filters through the address", () => {
    const f = { q: "shop & co", date: "2025-01-05..2025-01-09", account: id, category: "lending", page: 4 };
    expect(parseFilter(Object.fromEntries(new URLSearchParams(filterQuery(f))))).toEqual(f);
  });
  it("drops what is not a filter and bounds the page", () => {
    expect(parseFilter({ d: "2026-02-30..2026-03-01", a: "x", c: "y", p: "999999" })).toEqual({ q: "", date: "", account: "", category: "", page: 100 });
  });
});

describe("dates", () => {
  it("follows the pay cutoffs", () => {
    expect(dateRange("this-cutoff", today, paydays)).toEqual({ from: "2026-03-11", to: "2026-03-24" });
    expect(dateRange("last-cutoff", today, paydays)).toEqual({ from: "2026-02-25", to: "2026-03-10" });
  });
  it("knows the months", () => {
    expect(dateRange("this-month", today, paydays)).toEqual({ from: "2026-03-01", to: "2026-03-31" });
    expect(dateRange("last-month", today, paydays)).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  it("puts a picked range in order and covers whole Manila days", () => {
    const r = dateRange("2025-12-31..2025-12-30", today, paydays)!;
    expect(manilaBounds(r)).toEqual({ gte: "2025-12-30T00:00:00+08:00", lt: "2026-01-01T00:00:00+08:00" });
    expect(dateRange("", today, paydays)).toBeNull();
  });
  it("names days and filters", () => {
    expect(dayName(today, today)).toBe("Today");
    expect(dayName(isoDate("2026-03-11"), today)).toBe("Yesterday");
    expect(dayName(isoDate("2026-03-08"), today)).toBe("Sun 8 Mar");
    expect(dayName(isoDate("2025-03-08"), today)).toBe("Sat 8 Mar 2025");
    expect(dateName("last-cutoff", today)).toBe("Last cutoff");
    expect(dateName("2026-03-01..2026-03-04", today)).toBe("1 Mar – 4 Mar");
    expect(dateName("", today)).toBe("Any date");
  });
});

describe("search", () => {
  it("takes the syntax out of typed text", () => {
    expect(likeText(' a"b%c ')).toBe("*a_b_c*");
  });
  it("finds a person in loans and in others", () => {
    const tags = new Map([["a", "Lent to Sam"], ["b", "Paid back by Alex"]]);
    const owners = new Map([["c", "Sam, bank 1234"]]);
    expect(personIds("sam", tags, owners)).toEqual(["a", "c"]);
    expect(personIds("lent", tags, owners)).toEqual([]);
  });
});

describe("rows and totals", () => {
  const side = (rowId: string, amount: number, peerId: string | null, kind: "expense" | "transfer" = "expense") => ({ id: rowId, amount, peerId, kind, status: "confirmed" as const, account: "", source: "" });
  it("counts a transfer's two sides as one row", () => {
    const rows = [side("a", -100, "b", "transfer"), side("b", 100, "a", "transfer"), side("c", -5, null), side("d", -5, null)];
    expect(pageOfRows(rows, 1)).toEqual({ ids: ["a", "b", "c", "d"], total: 3, page: 1 });
  });
  it("gives ten rows a page and never passes the last", () => {
    const rows = Array.from({ length: 12 }, (_, i) => side(`r${i}`, -5, null));
    expect(pageOfRows(rows, 2)).toEqual({ ids: ["r10", "r11"], total: 12, page: 2 });
    expect(pageOfRows(rows, 9).page).toBe(2);
    expect(pageOfRows([], 3)).toEqual({ ids: [], total: 0, page: 1 });
  });
  it("adds up money out per Manila day, without transfers", () => {
    expect(
      dayTotals([
        { occurredAt: "2026-03-11T17:00:00Z", amount: -100, kind: "expense" },
        { occurredAt: "2026-03-12T01:00:00Z", amount: -50, kind: "expense" },
        { occurredAt: "2026-03-12T01:00:00Z", amount: -900, kind: "transfer" },
        { occurredAt: "2026-03-12T01:00:00Z", amount: 700, kind: "income" },
      ]),
    ).toEqual({ "2026-03-12": 150 });
  });
});

describe("the sheet button", () => {
  it("says what it will do", () => {
    expect(confirmWords("spend", "Wants")).toEqual(["Confirm ", " to Wants"]);
    expect(confirmWords("transfer", "Savings")).toEqual(["Confirm transfer of ", " to Savings"]);
    expect(confirmWords("transfer", null)).toEqual(["Confirm transfer of ", ""]);
    expect(confirmWords("refund", null)).toEqual(["Confirm ", " refund"]);
    expect(confirmWords("payback", "Sam")).toEqual(["Confirm ", " payback from Sam"]);
  });
  it("says what is missing", () => {
    const none = { toOthers: false, lending: false, payingBack: false, noCategory: false };
    expect(blockedWords({ ...none, noCategory: true })).toBe("Pick a category to confirm");
    expect(blockedWords({ ...none, lending: true })).toBe("Say who you are lending to");
    expect(blockedWords(none)).toBe("Waiting for the other side of a transfer");
  });
});
