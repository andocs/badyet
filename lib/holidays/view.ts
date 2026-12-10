import { holidayName, PH_HOLIDAYS } from "@/lib/domain/holidays";
import type { HolidayChange } from "./store";

export interface HolidayRow {
  date: string;
  name: string;
  /** "built-in" and "added" are holidays; "off" is a built-in day you count as a working day. */
  state: "built-in" | "added" | "off";
}

/** The years the list can be shown for: the built-in ones, and any year you added a day in. */
export function holidayYears(changes: readonly HolidayChange[]): number[] {
  const years = new Set([...PH_HOLIDAYS, ...changes.map((c) => c.date)].map((d) => Number(d.slice(0, 4))));
  return [...years].sort((a, b) => a - b);
}

export function holidayRows(year: number, changes: readonly HolidayChange[]): HolidayRow[] {
  const mine = new Map(changes.map((c) => [c.date, c]));
  const builtIn: HolidayRow[] = PH_HOLIDAYS.filter((d) => Number(d.slice(0, 4)) === year).map((d) => ({ date: d, name: holidayName(d), state: mine.get(d)?.kind === "remove" ? "off" : "built-in" }));
  const added: HolidayRow[] = changes.filter((c) => c.kind === "add" && Number(c.date.slice(0, 4)) === year && !PH_HOLIDAYS.includes(c.date)).map((c) => ({ date: c.date, name: c.name ?? "Holiday", state: "added" }));
  return [...builtIn, ...added].sort((a, b) => a.date.localeCompare(b.date));
}

/** The first holiday on or after `today`. */
export function nextHoliday(today: string, changes: readonly HolidayChange[]): HolidayRow | null {
  for (const year of holidayYears(changes)) {
    const hit = holidayRows(year, changes).find((h) => h.state !== "off" && h.date >= today);
    if (hit) return hit;
  }
  return null;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Thu 24 Dec". */
export const holidayDay = (date: string): string => `${DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

export const HOLIDAYS_PER_PAGE = 5;

/** One page of a year's list, with the "1–5 of 18" figures. `page` null opens on the page holding the next day from `today`. */
export function holidayPage(rows: readonly HolidayRow[], page: number | null, today: string): { page: number; pages: number; shown: HolidayRow[]; from: number; to: number; total: number } {
  const pages = Math.max(1, Math.ceil(rows.length / HOLIDAYS_PER_PAGE));
  const ahead = rows.findIndex((h) => h.date >= today);
  const wanted = page ?? (ahead < 0 ? pages - 1 : Math.floor(ahead / HOLIDAYS_PER_PAGE));
  const at = Math.min(pages - 1, Math.max(0, wanted));
  const shown = rows.slice(at * HOLIDAYS_PER_PAGE, at * HOLIDAYS_PER_PAGE + HOLIDAYS_PER_PAGE);
  return { page: at, pages, shown, from: rows.length === 0 ? 0 : at * HOLIDAYS_PER_PAGE + 1, to: at * HOLIDAYS_PER_PAGE + shown.length, total: rows.length };
}
