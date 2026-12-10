import { describe, expect, it } from "vitest";
import { isoDate, lastPayday, nextPayday, periodOf, type YearMonth, paydayOn } from "./dates";
import { earlierWorkingDay, holidaySet, isWorkingDay } from "./holidays";
import { cutoffSettingsFromPaydays } from "@/lib/engine/months";
import { dueAfter } from "@/lib/cards/billing";

const s = cutoffSettingsFromPaydays(10, 25);
const ym = (m: string) => m as YearMonth;

describe("paydays on weekends and holidays", () => {
  it("moves earlier, never later, over weekends and holidays", () => {
    expect(earlierWorkingDay("2027-01-10")).toBe("2027-01-08"); // Sunday -> Friday
    expect(earlierWorkingDay("2026-12-25")).toBe("2026-12-23"); // Christmas, with Christmas Eve also off
    expect(earlierWorkingDay("2027-04-10")).toBe("2027-04-08"); // Saturday after a holiday Friday
    expect(earlierWorkingDay("2026-12-10")).toBe("2026-12-10"); // an ordinary Thursday stays
    expect(isWorkingDay("2027-02-25")).toBe(true); // a special working day
  });

  it("lets the editable list add a holiday or turn a built-in one into a working day", () => {
    const set = holidaySet([{ date: "2026-12-10", kind: "add" }, { date: "2026-12-08", kind: "remove" }]);
    expect(earlierWorkingDay("2026-12-10", set)).toBe("2026-12-09");
    expect(isWorkingDay("2026-12-08", set)).toBe(true);
  });

  it("starts each cutoff with the shifted pay", () => {
    expect(paydayOn(ym("2027-01"), 1, s).date).toBe("2027-01-08");
    expect(periodOf(isoDate("2027-01-09"), s)).toMatchObject({ which: 1, start: "2027-01-09" });
    expect(periodOf(isoDate("2026-12-23"), s)).toMatchObject({ which: 2, start: "2026-12-23" });
    expect(periodOf(isoDate("2026-12-22"), s)).toMatchObject({ which: 1 });
  });

  it("knows the last and the next payday, counting the day itself", () => {
    expect(lastPayday(isoDate("2026-12-10"), s)).toMatchObject({ date: "2026-12-10", which: 1 });
    expect(nextPayday(isoDate("2026-12-10"), s)).toMatchObject({ date: "2026-12-10", which: 1 });
    expect(nextPayday(isoDate("2026-12-11"), s)).toMatchObject({ date: "2026-12-23", which: 2 });
  });

  it("moves a card due date later, to the next working day", () => {
    expect(dueAfter(isoDate("2026-12-20"), 10)).toBe("2027-01-11"); // Sunday -> Monday
    expect(dueAfter(isoDate("2026-11-20"), 10)).toBe("2026-12-10");
    expect(dueAfter(isoDate("2027-04-20"), 1)).toBe("2027-05-03"); // 1 May is Labor Day on a Saturday
  });
});
