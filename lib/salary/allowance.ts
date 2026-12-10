import type { SupabaseClient } from "@supabase/supabase-js";

/** Editing a recurring allowance: the web action and the phone share this check and write. */
export interface AllowanceInput {
  name: string;
  /** Centavos. */
  amount: number;
  frequency: "monthly" | "yearly";
  payMonth: number | null;
  /** YYYY-MM. */
  startsOn: string;
  endsOn: string | null;
  cutoff: "first" | "second";
  taxable: boolean;
}

type Result = { ok: true } | { error: string };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateAllowance(input: unknown): { ok: true; value: AllowanceInput } | { ok: false; error: string } {
  const p = (input ?? {}) as Record<string, unknown>;
  const name = typeof p.name === "string" ? p.name.trim() : "";
  if (name.length < 1 || name.length > 60) return { ok: false, error: "Give it a name of up to 60 characters." };
  if (typeof p.amount !== "number" || !Number.isInteger(p.amount) || p.amount <= 0 || p.amount > 100_000_000_000) return { ok: false, error: "Enter an amount above zero." };
  if (p.frequency !== "monthly" && p.frequency !== "yearly") return { ok: false, error: "Say how often it is paid." };
  const payMonth = p.frequency === "yearly" ? p.payMonth : null;
  if (p.frequency === "yearly" && !(typeof payMonth === "number" && Number.isInteger(payMonth) && payMonth >= 1 && payMonth <= 12)) return { ok: false, error: "Pick the month a yearly allowance lands." };
  if (typeof p.startsOn !== "string" || !MONTH.test(p.startsOn)) return { ok: false, error: "Pick the month it starts." };
  const endsOn = p.endsOn === null || p.endsOn === undefined || p.endsOn === "" ? null : p.endsOn;
  if (endsOn !== null && (typeof endsOn !== "string" || !MONTH.test(endsOn) || endsOn < p.startsOn)) return { ok: false, error: "The end month cannot be before the start month." };
  if (p.cutoff !== "first" && p.cutoff !== "second") return { ok: false, error: "Pick the cutoff it is paid in." };
  return { ok: true, value: { name, amount: p.amount, frequency: p.frequency, payMonth: payMonth as number | null, startsOn: p.startsOn, endsOn: endsOn as string | null, cutoff: p.cutoff, taxable: p.taxable === true } };
}

export async function updateAllowance(supabase: SupabaseClient, id: string, input: unknown): Promise<Result> {
  if (!UUID.test(id)) return { error: "That allowance was not found." };
  const v = validateAllowance(input);
  if (!v.ok) return { error: v.error };
  const a = v.value;
  const { error } = await supabase
    .from("allowances")
    .update({ name: a.name, amount: a.amount, frequency: a.frequency, pay_month: a.payMonth, starts_on: `${a.startsOn}-01`, ends_on: a.endsOn ? `${a.endsOn}-01` : null, payslip_cutoff: a.cutoff, taxable: a.taxable })
    .eq("id", id);
  if (error) return { error: "Could not save that. Try again." };
  // Its entry on the timeline moves with the start month.
  const moved = await supabase.from("salary_events").update({ effective_month: `${a.startsOn}-01` }).eq("allowance_id", id);
  return moved.error ? { error: "Saved, but its timeline entry did not move. Try again." } : { ok: true };
}
