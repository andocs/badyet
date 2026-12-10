/**
 * Philippine non-working days, and what happens to a date that falls on a weekend or holiday: a payday moves EARLIER (never
 * later) to the closest working day before it; a credit card due date moves LATER to the next working day.
 *
 * Regular and special non-working days from Proclamation No. 1006 (2026) and No. 1427 (2027). Special working days
 * (EDSA anniversary) are not listed. Eid'l Fitr and Eid'l Adha are proclaimed separately each year: add them here, or in
 * the editable list, once announced.
 */
export const PH_HOLIDAYS: readonly string[] = [
  "2026-01-01", "2026-02-17", "2026-04-02", "2026-04-03", "2026-04-04", "2026-04-09", "2026-05-01", "2026-06-12",
  "2026-08-21", "2026-08-31", "2026-11-01", "2026-11-02", "2026-11-30", "2026-12-08", "2026-12-24", "2026-12-25",
  "2026-12-30", "2026-12-31",
  "2027-01-01", "2027-02-06", "2027-03-25", "2027-03-26", "2027-03-27", "2027-04-09", "2027-05-01", "2027-06-12",
  "2027-08-21", "2027-08-30", "2027-11-01", "2027-11-02", "2027-11-30", "2027-12-08", "2027-12-24", "2027-12-25",
  "2027-12-30", "2027-12-31",
];

export const BUILT_IN_HOLIDAYS: ReadonlySet<string> = new Set(PH_HOLIDAYS);

const NAMES: Record<string, string> = {
  "01-01": "New Year's Day", "04-09": "Araw ng Kagitingan", "05-01": "Labor Day", "06-12": "Independence Day", "08-21": "Ninoy Aquino Day",
  "11-01": "All Saints' Day", "11-02": "All Souls' Day", "11-30": "Bonifacio Day", "12-08": "Immaculate Conception", "12-24": "Christmas Eve",
  "12-25": "Christmas Day", "12-30": "Rizal Day", "12-31": "Last day of the year",
};
/** The days that move with the calendar. */
const MOVING: Record<string, string> = {
  "2026-02-17": "Chinese New Year", "2026-04-02": "Maundy Thursday", "2026-04-03": "Good Friday", "2026-04-04": "Black Saturday", "2026-08-31": "National Heroes Day",
  "2027-02-06": "Chinese New Year", "2027-03-25": "Maundy Thursday", "2027-03-26": "Good Friday", "2027-03-27": "Black Saturday", "2027-08-30": "National Heroes Day",
};
export const holidayName = (date: string): string => MOVING[date] ?? NAMES[date.slice(5)] ?? "Holiday";

let active: ReadonlySet<string> = BUILT_IN_HOLIDAYS;
/** The list in force: the built-in days with your changes, once they have been loaded. */
export const activeHolidays = (): ReadonlySet<string> => active;

export function setHolidayChanges(changes: readonly { date: string; kind: "add" | "remove" }[]): void {
  active = holidaySet(changes);
}

/** The built-in list with the user's own changes: days added, and built-in days they say are working days after all. */
export function holidaySet(changes: readonly { date: string; kind: "add" | "remove" }[] = []): ReadonlySet<string> {
  if (changes.length === 0) return BUILT_IN_HOLIDAYS;
  const set = new Set(PH_HOLIDAYS);
  for (const c of changes) {
    if (c.kind === "add") set.add(c.date);
    else set.delete(c.date);
  }
  return set;
}

const DAY = 86_400_000;

export function isWorkingDay(date: string, holidays: ReadonlySet<string> = activeHolidays()): boolean {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !holidays.has(date);
}

/** The date itself when it is a working day, otherwise the next working day after it. */
export function laterWorkingDay(date: string, holidays: ReadonlySet<string> = activeHolidays()): string {
  let at = Date.parse(`${date}T00:00:00Z`);
  let day = date;
  for (let i = 0; i < 31 && !isWorkingDay(day, holidays); i += 1) {
    at += DAY;
    day = new Date(at).toISOString().slice(0, 10);
  }
  return day;
}

/** The date itself when it is a working day, otherwise the closest working day before it. */
export function earlierWorkingDay(date: string, holidays: ReadonlySet<string> = activeHolidays()): string {
  let at = Date.parse(`${date}T00:00:00Z`);
  let day = date;
  for (let i = 0; i < 31 && !isWorkingDay(day, holidays); i += 1) {
    at -= DAY;
    day = new Date(at).toISOString().slice(0, 10);
  }
  return day;
}
