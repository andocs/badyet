import type { IsoDate } from "@/lib/domain/dates";
import type { CardReminder } from "./reminders";

/** What this device remembers about reminders: which were read, which are put off, and the day of the last pop-up. */
export interface ReminderState {
  read: string[];
  /** Reminder id to the day it comes back. */
  snoozed: Record<string, string>;
  popped: string | null;
}

export const REMINDER_STORE_KEY = "card-reminders";

const EMPTY: ReminderState = { read: [], snoozed: {}, popped: null };

export function parseReminderState(raw: string | null): ReminderState {
  try {
    const v = JSON.parse(raw ?? "") as Partial<ReminderState> | null;
    return {
      read: Array.isArray(v?.read) ? v.read : [],
      snoozed: v?.snoozed && typeof v.snoozed === "object" ? v.snoozed : {},
      popped: typeof v?.popped === "string" ? v.popped : null,
    };
  } catch {
    return EMPTY;
  }
}

/** What the remembering needs to know about a reminder. */
type Remembered = Pick<CardReminder, "key" | "stamp" | "tone">;

export const reminderId = (r: Remembered): string => `${r.key}@${r.stamp}`;

/** The list: everything not put off. */
export const shownReminders = <T extends Remembered>(all: readonly T[], s: ReminderState, today: IsoDate): T[] => all.filter((r) => !((s.snoozed[reminderId(r)] ?? "") > today));

export const isRead = (r: Remembered, s: ReminderState): boolean => s.read.includes(reminderId(r));

/** The number on the bell. */
export const unreadCount = (all: readonly Remembered[], s: ReminderState, today: IsoDate): number => shownReminders(all, s, today).filter((r) => !isRead(r, s)).length;

export const markAllRead = (all: readonly Remembered[], s: ReminderState): ReminderState => ({ ...s, read: [...new Set([...s.read, ...all.map(reminderId)])].slice(-100) });

/** Later, or "Remind me tomorrow": gone until the next day, or until the day you pick. */
export function snooze(r: Remembered, s: ReminderState, today: IsoDate, until?: string): ReminderState {
  const back = until ?? new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const kept = Object.fromEntries(Object.entries(s.snoozed).filter(([, day]) => day > today));
  return { ...s, snoozed: { ...kept, [reminderId(r)]: back } };
}

/** The most urgent reminder that has not been read or put off (the list comes most urgent first). */
export const urgentReminder = <T extends Remembered>(all: readonly T[], s: ReminderState, today: IsoDate): T | null =>
  shownReminders(all, s, today).find((r) => r.tone === "warn" && !isRead(r, s)) ?? null;

/** One pop-up a day. */
export const popupDue = <T extends Remembered>(all: readonly T[], s: ReminderState, today: IsoDate): T | null => (s.popped === today ? null : urgentReminder(all, s, today));
