import type { IsoDate } from "@/lib/domain/dates";
import { formatPesos, money } from "@/lib/domain/money";
import { shortDate } from "@/lib/now/format";
import { daysBetween } from "./billing";
import type { Card } from "./load";

export interface CardReminder {
  key: string;
  card: string;
  /** "warn" = act soon; "info" = good to know. */
  tone: "warn" | "info";
  text: string;
}

export const DEFAULT_WARN_PCT = 80;
/** How many days before a statement, and after one, the reminder about it shows. */
const NEAR = 3;
const DUE_SOON = 7;

const pesos = (n: number) => formatPesos(money(n));
const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

/** What to tell you about your cards today, the urgent ones first. */
export function cardReminders(cards: readonly Card[], today: IsoDate): CardReminder[] {
  const out: CardReminder[] = [];
  for (const c of cards) {
    const add = (id: string, tone: "warn" | "info", text: string) => out.push({ key: `${c.id}-${id}`, card: c.name, tone, text });
    const [running, last] = c.periods;

    // The last statement, until it is paid.
    if (last && last.remaining > 0) {
      const left = pesos(last.remaining);
      const of = `of the ${shortDate(last.end)} statement`;
      if (!last.dueOn) add("due", "warn", `${left} ${of} is still to pay.`);
      else if (today > last.dueOn) add("due", "warn", `${left} ${of} was due ${shortDate(last.dueOn)}. Pay it now.`);
      else {
        const days = daysBetween(today, last.dueOn);
        add("due", days <= DUE_SOON ? "warn" : "info", `Set aside ${left}: pay it by ${shortDate(last.dueOn)} (${inDays(days)}) to clear the ${shortDate(last.end)} statement in full.`);
      }
    }

    // Close to the limit: let it show on the statement before paying.
    const pct = c.warnPct ?? DEFAULT_WARN_PCT;
    if (c.limit !== null && c.owed * 100 >= c.limit * pct) {
      const used = `You have used ${Math.floor((c.owed * 100) / c.limit)}% of the limit, ${pesos(Math.max(0, c.limit - c.owed))} left.`;
      const hold = running && (!last || last.remaining === 0)
        ? ` Hold the full payment until the statement on ${shortDate(running.end)}${running.dueOn ? `, then pay it in full by ${shortDate(running.dueOn)}` : ""}.`
        : "";
      add("limit", "warn", used + hold);
    }

    if (running) {
      const toStatement = daysBetween(today, running.end);
      if (toStatement <= NEAR) add("statement", "info", `Statement ${inDays(toStatement)} (${shortDate(running.end)}). Charged this period: ${pesos(running.spent)}.${running.dueOn ? ` Prepare to pay it by ${shortDate(running.dueOn)}.` : ""}`);
      else if (daysBetween(running.start, today) < NEAR) add("fresh", "info", `A new billing period started ${shortDate(running.start)}. What you buy now has the longest time before payment${running.dueOn ? `: due ${shortDate(running.dueOn)}` : ""}.`);
    }

    if (c.target !== null && c.towardTarget < c.target) {
      const by = c.targetSince ? `since ${shortDate(c.targetSince)}` : running ? `before ${shortDate(running.end)}` : "this period";
      add("target", "info", `${pesos(c.target - c.towardTarget)} more to charge to reach your ${pesos(c.target)} spend target (${pesos(c.towardTarget)} so far ${by}).`);
    }
  }
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "warn" ? -1 : 1));
}
