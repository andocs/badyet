import type { SupabaseClient } from "@supabase/supabase-js";
import { isoDate } from "@/lib/domain/dates";
import { parsePesos } from "@/lib/domain/money";

export interface CardSettings {
  credit_limit: number | null;
  statement_day: number | null;
  due_day: number | null;
  warn_pct: number | null;
  spend_target: number | null;
  spend_target_since: string | null;
  remind_due: boolean;
  warn_on: boolean;
}

const MAX = 100_000_000_000;

/** Validates the card settings. Every field is optional; empty clears it. The switches are on unless sent as "0". */
export function parseCardSettings(input: Readonly<Record<string, string>>): { ok: true; value: CardSettings } | { ok: false; error: string } {
  const text = (k: string) => (input[k] ?? "").trim();
  const pesos = (k: string): number | null | undefined => {
    if (text(k) === "") return null;
    const n = parsePesos(text(k));
    return n === undefined || n <= 0 || n > MAX ? undefined : n;
  };
  const whole = (k: string, max: number): number | null | undefined => {
    if (text(k) === "") return null;
    const n = Number(text(k));
    return Number.isInteger(n) && n >= 1 && n <= max ? n : undefined;
  };
  const limit = pesos("creditLimit");
  if (limit === undefined) return { ok: false, error: "Enter the credit limit like 50,000." };
  const statement = whole("statementDay", 31);
  const due = whole("dueDay", 31);
  if (statement === undefined || due === undefined) return { ok: false, error: "Statement and due days are day-of-month numbers from 1 to 31." };
  const warn = whole("warnPct", 100);
  if (warn === undefined) return { ok: false, error: "The warning level is a percent from 1 to 100." };
  const target = pesos("spendTarget");
  if (target === undefined || (target === null && text("targetOn") === "1")) return { ok: false, error: "Enter the spend target like 20,000." };
  let since: string | null = null;
  if (text("targetSince") !== "") {
    try {
      since = isoDate(text("targetSince"));
    } catch {
      return { ok: false, error: "The date to count the target from is like 2026-12-31." };
    }
  }
  return { ok: true, value: { credit_limit: limit, statement_day: statement, due_day: due, warn_pct: warn, spend_target: target, spend_target_since: since, remind_due: text("remindDue") !== "0", warn_on: text("warnOn") !== "0" } };
}

export async function saveCardSettings(supabase: SupabaseClient, accountId: string, s: CardSettings): Promise<{ ok: true } | { error: string }> {
  const { warn_pct, spend_target, spend_target_since, remind_due, warn_on, ...basic } = s;
  const update = (values: Record<string, unknown>) => supabase.from("accounts").update(values).eq("id", accountId).eq("kind", "credit");
  const first = await update(basic);
  if (first.error) return { error: "Could not save the card settings. Try again." };
  const goals = await update({ warn_pct, spend_target, spend_target_since });
  const flags = await update({ remind_due, warn_on });
  // Before a migration its columns do not exist: that only matters if you changed one from its default.
  if (goals.error && (warn_pct !== null || spend_target !== null || spend_target_since !== null)) {
    return { error: "The limit and days were saved. The warning level and spend target need the latest database update." };
  }
  if (flags.error && (!remind_due || !warn_on)) return { error: "The other settings were saved. Switching reminders off needs the latest database update." };
  return { ok: true };
}
