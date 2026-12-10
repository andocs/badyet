import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Writes a bonus rule. A database without the `taxable` update still saves taxable bonuses (the old behaviour); only a
 * non-taxable one has to wait for it.
 */
export async function writeRule(supabase: SupabaseClient, id: string | undefined, values: Record<string, unknown>, taxable: boolean): Promise<{ ok: true } | { error: string }> {
  const write = (v: Record<string, unknown>) => (id ? supabase.from("bonus_rules").update(v).eq("id", id) : supabase.from("bonus_rules").insert(v));
  let { error } = await write({ ...values, taxable });
  if (error && /taxable/i.test(error.message ?? "")) {
    if (!taxable) return { error: "Apply the latest database update before saving a non-taxable bonus." };
    ({ error } = await write(values));
  }
  return error ? { error: "Could not save the bonus. Try again." } : { ok: true };
}
