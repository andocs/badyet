import type { IsoDate } from "@/lib/domain/dates";
import { formatPesos, money } from "@/lib/domain/money";
import { dayLabel, shortDate } from "@/lib/now/format";
import { daysBetween } from "./billing";
import type { Card } from "./load";

export interface CardReminder {
  key: string;
  /** The period it is about, so a new period's reminder starts unread. */
  stamp: string;
  cardId: string;
  card: string;
  type: "due" | "limit" | "statement" | "fresh" | "target";
  /** "warn" = act soon; "info" = good to know. */
  tone: "warn" | "info";
  title: string;
  detail: string;
  /** The longer line for the pop-up. */
  text: string;
}

export const DEFAULT_WARN_PCT = 80;
/** How many days before a statement, and after one, the reminder about it shows. */
const NEAR = 3;
/** The due reminder turns urgent this many days before. */
export const DUE_SOON = 3;

const pesos = (n: number) => formatPesos(money(n));
const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

/** What to tell you about your cards today, the urgent ones first (a due payment before anything else). */
export function cardReminders(cards: readonly Card[], today: IsoDate): CardReminder[] {
  const out: CardReminder[] = [];
  for (const c of cards) {
    const [running, last] = c.periods;
    const add = (type: CardReminder["type"], tone: "warn" | "info", title: string, detail: string, text: string) =>
      out.push({ key: `${c.id}-${type}`, stamp: (type === "due" ? last?.end : running?.end) ?? "", cardId: c.id, card: c.name, type, tone, title, detail, text });

    // The last statement, until it is paid. With the reminder off, only once it is overdue.
    if (last && last.remaining > 0) {
      const left = pesos(last.remaining);
      const statement = `the ${shortDate(last.end)} statement`;
      const overdue = !!last.dueOn && today > last.dueOn;
      if (overdue) add("due", "warn", `${left} is overdue`, `${c.name} · was due ${shortDate(last.dueOn!)}`, `${left} of ${statement} was due ${shortDate(last.dueOn!)}. Pay it now.`);
      else if (c.remindDue && !last.dueOn) add("due", "warn", `${left} still to pay`, `${c.name} · ${statement}`, `${left} of ${statement} is still to pay.`);
      else if (c.remindDue) {
        const days = daysBetween(today, last.dueOn!);
        add("due", days <= DUE_SOON ? "warn" : "info", `${left} due ${inDays(days)}`, `${c.name} · clears ${statement}`, `${c.name} · pay by ${dayLabel(last.dueOn!)} to avoid interest`);
      }
    }

    // Close to the limit: let it show on the statement before paying.
    const pct = c.warnPct ?? DEFAULT_WARN_PCT;
    if (c.warnOn && c.limit !== null && c.owed * 100 >= c.limit * pct) {
      const hold = running && (!last || last.remaining === 0)
        ? `Hold the full payment until the ${shortDate(running.end)} statement${running.dueOn ? `, then pay it in full by ${shortDate(running.dueOn)}` : ""}`
        : "";
      const left = `${pesos(Math.max(0, c.limit - c.owed))} left of the limit`;
      const title = `${c.name} is ${Math.floor((c.owed * 100) / c.limit)}% used`;
      add("limit", "warn", title, hold || left, `${left}.${hold ? ` ${hold}.` : ""}`);
    }

    if (running) {
      const toStatement = daysBetween(today, running.end);
      if (toStatement <= NEAR) {
        const detail = `${c.name} · ${pesos(running.spent)} charged this period`;
        add("statement", "info", `Statement ${inDays(toStatement)}`, detail, `${detail}.${running.dueOn ? ` Prepare to pay it by ${shortDate(running.dueOn)}.` : ""}`);
      } else if (daysBetween(running.start, today) < NEAR) {
        const detail = `${c.name} · what you buy now has the longest time to pay${running.dueOn ? `, due ${shortDate(running.dueOn)}` : ""}`;
        add("fresh", "info", "A new billing period started", detail, detail);
      }
    }

    if (c.target !== null && c.towardTarget < c.target) {
      const by = c.targetSince ? `counted since ${shortDate(c.targetSince)}` : running ? `before ${shortDate(running.end)}` : "this period";
      add("target", "info", `${pesos(c.target - c.towardTarget)} to your target`, `${c.name} · ${by}`, `${pesos(c.towardTarget)} of ${pesos(c.target)} so far.`);
    }
  }
  const rank = (r: CardReminder) => (r.tone === "info" ? 2 : r.type === "due" ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b));
}
