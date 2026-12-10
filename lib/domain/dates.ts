/**
 * Calendar helpers on ISO text dates (YYYY-MM-DD) and months (YYYY-MM).
 * No time zones and no clock: a date is a calendar date in Asia/Manila by convention (F.1).
 */

import { earlierWorkingDay } from './holidays';

declare const isoDateBrand: unique symbol;
declare const yearMonthBrand: unique symbol;

export type IsoDate = string & { readonly [isoDateBrand]: 'IsoDate' };
export type YearMonth = string & { readonly [yearMonthBrand]: 'YearMonth' };

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

export function isoDate(text: string): IsoDate {
  const match = DATE_PATTERN.exec(text);
  const year = Number(match?.[1]);
  const month = Number(match?.[2]);
  const day = Number(match?.[3]);
  if (!match || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError(`Not a calendar date: ${text}`);
  }
  return text as IsoDate;
}

export function yearMonth(text: string): YearMonth {
  const match = MONTH_PATTERN.exec(text);
  const month = Number(match?.[2]);
  if (!match || month < 1 || month > 12) {
    throw new RangeError(`Not a year-month: ${text}`);
  }
  return text as YearMonth;
}

export function parts(date: IsoDate): { year: number; month: number; day: number } {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)) };
}

export function monthParts(ym: YearMonth): { year: number; month: number } {
  return { year: Number(ym.slice(0, 4)), month: Number(ym.slice(5, 7)) };
}

export function monthOf(date: IsoDate): YearMonth {
  return date.slice(0, 7) as YearMonth;
}

export function makeDate(ym: YearMonth, day: number): IsoDate {
  const { year, month } = monthParts(ym);
  return isoDate(`${pad(year, 4)}-${pad(month, 2)}-${pad(Math.min(day, daysInMonth(year, month)), 2)}`);
}

export function addMonths(ym: YearMonth, count: number): YearMonth {
  const { year, month } = monthParts(ym);
  const index = year * 12 + (month - 1) + count;
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1, 2)}` as YearMonth;
}

/** Add months and keep the day, clamped to the end of a shorter month (31 Jan + 1 month = 28/29 Feb). */
export function addMonthsClamped(date: IsoDate, count: number): IsoDate {
  const { day } = parts(date);
  return makeDate(addMonths(monthOf(date), count), day);
}

/** Whole months from a to b (negative if b is earlier). */
export function monthsBetween(a: YearMonth, b: YearMonth): number {
  const pa = monthParts(a);
  const pb = monthParts(b);
  return (pb.year - pa.year) * 12 + (pb.month - pa.month);
}

export function compareDates(a: IsoDate, b: IsoDate): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isJanuary(ym: YearMonth): boolean {
  return ym.endsWith('-01');
}

export interface CutoffSettings {
  /** First day of period 1 (default 11). */
  readonly firstStartDay: number;
  /** First day of period 2 (default 25). */
  readonly secondStartDay: number;
  /**
   * Non-working days. When given, paydays (firstStartDay - 1 and secondStartDay) move earlier off weekends and holidays,
   * and the cutoffs follow the money: the first starts the day after the first pay, the second on the second pay.
   */
  readonly holidays?: ReadonlySet<string>;
}

export const DEFAULT_CUTOFFS: CutoffSettings = { firstStartDay: 11, secondStartDay: 25 };

export interface Period {
  /** YYYY-MM-1 or YYYY-MM-2, using the month in which the period starts. */
  readonly id: string;
  readonly which: 1 | 2;
  readonly start: IsoDate;
  /** Last day of the period, inclusive. */
  readonly end: IsoDate;
}

const DAY_MS = 86_400_000;
const shift = (date: string, days: number): IsoDate => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10) as IsoDate;

export interface Payday {
  /** The day the money lands. */
  readonly date: IsoDate;
  /** The month the payday belongs to, even when it moved into the month before. */
  readonly month: YearMonth;
  readonly which: 1 | 2;
}

/** The payday of one cutoff in one month, moved earlier off weekends and holidays when `settings.holidays` is given. */
export function paydayOn(month: YearMonth, which: 1 | 2, settings: CutoffSettings): Payday {
  const nominal = makeDate(month, which === 1 ? settings.firstStartDay - 1 : settings.secondStartDay);
  return { date: (settings.holidays ? earlierWorkingDay(nominal, settings.holidays) : nominal) as IsoDate, month, which };
}

function paydaysAround(date: IsoDate, settings: CutoffSettings): Payday[] {
  const m = monthOf(date);
  return [-1, 0, 1].flatMap((i) => [paydayOn(addMonths(m, i), 1, settings), paydayOn(addMonths(m, i), 2, settings)]).sort((a, b) => a.date.localeCompare(b.date));
}

/** The most recent payday on or before `date`. */
export function lastPayday(date: IsoDate, settings: CutoffSettings): Payday {
  return paydaysAround(date, settings).filter((p) => p.date <= date).pop()!;
}

/** The next payday on or after `date`. */
export function nextPayday(date: IsoDate, settings: CutoffSettings): Payday {
  return paydaysAround(date, settings).find((p) => p.date >= date)!;
}

/**
 * Period 1 runs from firstStartDay to the day before secondStartDay. Period 2 runs from
 * secondStartDay to the day before firstStartDay of the next month (F.1). With holidays, the two starts follow the shifted paydays.
 */
export function periodOf(date: IsoDate, settings: CutoffSettings = DEFAULT_CUTOFFS): Period {
  const month = monthOf(date);
  if (settings.holidays) {
    const around = [-1, 0, 1].flatMap((i) => [periodFor(addMonths(month, i), 1, settings), periodFor(addMonths(month, i), 2, settings)]);
    const hit = around.find((p) => p.start <= date && date <= p.end);
    if (hit) return hit;
  }
  const { day } = parts(date);
  if (day >= settings.secondStartDay) {
    return periodFor(month, 2, settings);
  }
  if (day >= settings.firstStartDay) {
    return periodFor(month, 1, settings);
  }
  return periodFor(addMonths(month, -1), 2, settings);
}

export function periodFor(month: YearMonth, which: 1 | 2, settings: CutoffSettings): Period {
  const shifted = !!settings.holidays;
  const firstStart = (m: YearMonth): IsoDate => (shifted ? shift(paydayOn(m, 1, settings).date, 1) : makeDate(m, settings.firstStartDay));
  const secondStart = (m: YearMonth): IsoDate => (shifted ? paydayOn(m, 2, settings).date : makeDate(m, settings.secondStartDay));
  if (which === 1) {
    return { id: `${month}-1`, which, start: firstStart(month), end: shifted ? shift(secondStart(month), -1) : makeDate(month, settings.secondStartDay - 1) };
  }
  return { id: `${month}-2`, which, start: secondStart(month), end: shifted ? shift(firstStart(addMonths(month, 1)), -1) : makeDate(addMonths(month, 1), settings.firstStartDay - 1) };
}
