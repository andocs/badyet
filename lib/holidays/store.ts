import type { SupabaseClient } from "@supabase/supabase-js";
import { BUILT_IN_HOLIDAYS, setHolidayChanges } from "@/lib/domain/holidays";

export interface HolidayChange {
  date: string;
  kind: "add" | "remove";
  name: string | null;
}

/** Your changes to the holiday list. A database without that table yet has none. */
export async function loadHolidayChanges(supabase: SupabaseClient): Promise<HolidayChange[]> {
  try {
    const r = await supabase.from("holiday_changes").select("on_date, kind, name").order("on_date");
    if (r.error || !r.data) return [];
    return (r.data as { on_date: string; kind: "add" | "remove"; name: string | null }[]).map((x) => ({ date: x.on_date, kind: x.kind, name: x.name }));
  } catch {
    return [];
  }
}

/** Loads your changes and puts them in force, so the cutoffs and due dates worked out next use them. Call it before computing dates. */
export async function applyHolidayChanges(supabase: SupabaseClient): Promise<HolidayChange[]> {
  const changes = await loadHolidayChanges(supabase);
  setHolidayChanges(changes);
  return changes;
}

export type HolidayResult = { ok: true } | { error: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (d: string) => DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

/**
 * "add" makes a day a holiday, "off" counts a built-in day as a working day, "reset" takes your change back (removes a day you
 * added, or restores a built-in one).
 */
export async function saveHoliday(supabase: SupabaseClient, input: { date: string; action: "add" | "off" | "reset"; name?: string }): Promise<HolidayResult> {
  if (!isDate(input.date)) return { error: "Pick a date." };
  const name = (input.name ?? "").trim();
  if (input.action === "add") {
    if (!name) return { error: "Give the holiday a name." };
    if (name.length > 60) return { error: "Keep the name under 60 characters." };
    if (BUILT_IN_HOLIDAYS.has(input.date)) return { error: "That day is already a holiday." };
  }
  if (input.action === "off" && !BUILT_IN_HOLIDAYS.has(input.date)) return { error: "Only a built-in holiday can be counted as a working day." };
  const r =
    input.action === "reset"
      ? await supabase.from("holiday_changes").delete().eq("on_date", input.date)
      : await supabase.from("holiday_changes").upsert({ on_date: input.date, kind: input.action === "add" ? "add" : "remove", name: input.action === "add" ? name : null }, { onConflict: "user_id,on_date" });
  return r.error ? { error: "Could not save the holiday. If this keeps happening, the database update may be missing." } : { ok: true };
}
