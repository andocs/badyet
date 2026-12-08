import { describe, expect, it } from "vitest";
import { isoDate } from "@/lib/domain/dates";
import { markAllRead, parseReminderState, popupDue, shownReminders, snooze, unreadCount } from "./inbox";
import type { CardReminder } from "./reminders";

const reminder = (key: string, tone: "warn" | "info", stamp = "2026-11-20"): CardReminder => ({ key, stamp, cardId: "c", card: "Card", type: "due", tone, title: key, detail: "", text: "" });
const all = [reminder("a", "warn"), reminder("b", "info")];
const today = isoDate("2026-12-08");
const fresh = parseReminderState(null);

describe("reminders kept on the device", () => {
  it("starts empty, and survives a broken value", () => {
    expect(fresh).toEqual({ read: [], snoozed: {}, popped: null });
    expect(parseReminderState("{oops")).toEqual(fresh);
    expect(parseReminderState("null")).toEqual(fresh);
  });
  it("counts what is unread, and none after Mark all read, until a new period", () => {
    expect(unreadCount(all, fresh, today)).toBe(2);
    const read = markAllRead(all, fresh);
    expect(unreadCount(all, read, today)).toBe(0);
    expect(unreadCount([reminder("a", "warn", "2026-12-20")], read, today)).toBe(1);
  });
  it("puts one off until tomorrow", () => {
    const later = snooze(all[0]!, fresh, today);
    expect(shownReminders(all, later, today).map((r) => r.key)).toEqual(["b"]);
    expect(shownReminders(all, later, isoDate("2026-12-09"))).toHaveLength(2);
  });
  it("puts one off until a day you pick", () => {
    const later = snooze(all[0]!, fresh, today, "2026-12-15");
    expect(shownReminders(all, later, isoDate("2026-12-14")).map((r) => r.key)).toEqual(["b"]);
    expect(shownReminders(all, later, isoDate("2026-12-15"))).toHaveLength(2);
  });
  it("pops up the most urgent one once a day, and never an info or a read one", () => {
    expect(popupDue(all, fresh, today)?.key).toBe("a");
    expect(popupDue(all, { ...fresh, popped: today }, today)).toBeNull();
    expect(popupDue(all, { ...fresh, popped: "2026-12-07" }, today)?.key).toBe("a");
    expect(popupDue(all, markAllRead(all, fresh), today)).toBeNull();
    expect(popupDue([all[1]!], fresh, today)).toBeNull();
  });
});
