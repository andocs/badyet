import { describe, expect, it } from "vitest";
import { holidayDay, holidayPage, holidayRows, nextHoliday } from "./view";

describe("the holiday list", () => {
  const changes = [{ date: "2027-03-20", kind: "add" as const, name: "Eid'l Fitr" }, { date: "2026-12-24", kind: "remove" as const, name: null }];

  it("mixes built-in and added days and marks a switched-off one", () => {
    expect(holidayRows(2027, changes).find((h) => h.date === "2027-03-20")).toMatchObject({ name: "Eid'l Fitr", state: "added" });
    expect(holidayRows(2026, changes).find((h) => h.date === "2026-12-24")).toMatchObject({ name: "Christmas Eve", state: "off" });
  });

  it("finds the next day that counts, skipping a switched-off one", () => {
    expect(nextHoliday("2026-12-10", [])?.date).toBe("2026-12-24");
    expect(nextHoliday("2026-12-10", changes)?.date).toBe("2026-12-25");
    expect(holidayDay("2026-12-24")).toBe("Thu 24 Dec");
  });
});

describe("holiday pages", () => {
  const rows = holidayRows(2026, []);
  it("shows five at a time, opening on the page with the next day", () => {
    expect(holidayPage(rows, null, "2026-12-10")).toMatchObject({ pages: 4, page: 2, from: 11, to: 15, total: 18 });
    expect(holidayPage(rows, 99, "2026-12-10")).toMatchObject({ page: 3, from: 16, to: 18 });
    expect(holidayPage(rows, 0, "2026-12-10").shown).toHaveLength(5);
  });
});
