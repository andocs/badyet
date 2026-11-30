import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Which savings fund a budget line belongs to. The columns are newer than the rest of a line, so they are read and written on their
 * own and a database without that update keeps working.
 */

/** A line's choice in the editor: a fund (or none), or a new fund made along with the line. */
export type FundChoice = { id: string | null } | { create: { name: string; target: number | null } };

/** What the editors hold: "" = not chosen yet, FUND_NONE, FUND_NEW or a fund's id. */
export const FUND_NONE = "none";
export const FUND_NEW = "new";
export const CHOOSE_FUND = "Choose the savings fund this line goes into, make a new one, or pick No fund.";

/** The editor's pick as the saved choice. `cap` is centavos, null when left empty. */
export function choiceFrom(picked: string, newName: string, cap: number | null): FundChoice | { error: string } {
  if (picked === "") return { error: CHOOSE_FUND };
  if (picked === FUND_NONE) return { id: null };
  return picked === FUND_NEW ? { create: { name: newName.trim(), target: cap } } : { id: picked };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEEDS_UPDATE = "Linking lines to funds needs the latest database update (the rev-66 migration).";
type Result = { ok: true } | { error: string };

/** Line id to fund id. Empty before the database update. */
export async function loadFundLinks(supabase: SupabaseClient): Promise<{ ready: boolean; links: Map<string, string> }> {
  const r = await supabase.from("budget_lines_v2").select("id, fund_id").not("fund_id", "is", null);
  if (r.error) return { ready: false, links: new Map() };
  return { ready: true, links: new Map(((r.data ?? []) as { id: string; fund_id: string }[]).map((l) => [l.id, l.fund_id])) };
}

/** The editor's fund choice from a line's input. undefined = it was not asked. */
export function readFundChoice(input: unknown): FundChoice | undefined | { error: string } {
  const f = (input as { fund?: unknown } | null)?.fund;
  if (f === undefined) return undefined;
  const o = (f ?? {}) as { id?: unknown; create?: { name?: unknown; target?: unknown } };
  if (o.create) {
    const name = typeof o.create.name === "string" ? o.create.name.trim() : "";
    const target = o.create.target;
    if (name.length < 1 || name.length > 40) return { error: "Give the new fund a name of up to 40 characters." };
    if (target !== null && !(typeof target === "number" && Number.isInteger(target) && target > 0 && target <= 100_000_000_000)) return { error: "Enter the new fund's cap, like 24,000, or leave it empty." };
    return { create: { name, target: target as number | null } };
  }
  if (o.id === null) return { id: null };
  return typeof o.id === "string" && UUID.test(o.id) ? { id: o.id } : { error: "Pick a fund from the list." };
}

/** Whether a line can belong to a fund: it is in a savings category and is not "whatever is left". */
export async function canHaveFund(supabase: SupabaseClient, categoryId: string, rule: string): Promise<boolean> {
  if (rule === "rest") return false;
  const cat = await supabase.from("categories").select("group_id").eq("id", categoryId).maybeSingle();
  const groupId = (cat.data as { group_id?: string } | null)?.group_id;
  if (!groupId) return false;
  const group = await supabase.from("category_groups").select("feeds_savings").eq("id", groupId).maybeSingle();
  return (group.data as { feeds_savings?: boolean } | null)?.feeds_savings === true;
}

/** Checks a choice before the line is saved, so a bad one saves nothing. */
export async function checkFundChoice(supabase: SupabaseClient, choice: FundChoice): Promise<Result> {
  const wantsLink = "create" in choice || choice.id !== null;
  if (!wantsLink) return { ok: true };
  const probe = await supabase.from("budget_lines_v2").select("fund_id").limit(1);
  if (probe.error) return { error: NEEDS_UPDATE };
  if ("create" in choice) {
    const same = await supabase.from("funds").select("id").ilike("name", choice.create.name.replace(/[%_\\]/g, "\\$&")).is("archived_at", null).limit(1);
    return (same.data?.length ?? 0) > 0 ? { error: `You already have a fund called ${choice.create.name}. Pick it from the list.` } : { ok: true };
  }
  const found = await supabase.from("funds").select("id").eq("id", choice.id!).is("archived_at", null).maybeSingle();
  return found.data ? { ok: true } : { error: "That fund was not found." };
}

/**
 * Saves a line's fund, making the fund first when asked. The same line in your other budgets (same name and category) that has no
 * fund yet gets the same one, so each budget funds it by its own amount.
 */
export async function applyFundChoice(supabase: SupabaseClient, line: { id: string; name: string; categoryId: string }, choice: FundChoice): Promise<Result> {
  let fundId: string | null;
  if ("create" in choice) {
    const last = await supabase.from("funds").select("priority").is("archived_at", null).order("priority", { ascending: false }).limit(1).maybeSingle();
    const made = await supabase.from("funds").insert({ name: choice.create.name, rule: "cap", target: choice.create.target, priority: (((last.data as { priority?: number } | null)?.priority) ?? 0) + 1 }).select("id").single();
    if (made.error || !made.data) return { error: "The line was saved, but the fund was not made. Edit the line to try again." };
    fundId = (made.data as { id: string }).id;
  } else fundId = choice.id;
  const mine = await supabase.from("budget_lines_v2").update({ fund_id: fundId }).eq("id", line.id);
  // Clearing a link on a database without the column has nothing to clear.
  if (mine.error) return fundId === null ? { ok: true } : { error: NEEDS_UPDATE };
  if (fundId !== null) await supabase.from("budget_lines_v2").update({ fund_id: fundId }).eq("name", line.name).eq("category_id", line.categoryId).is("fund_id", null);
  return { ok: true };
}

/** "Also top up from shared savings" on a fund fed by budget lines. Not in the input = left as it is. */
export async function saveTopUp(supabase: SupabaseClient, fundId: string, input: unknown): Promise<Result> {
  const on = (input as { topUp?: unknown } | null)?.topUp;
  if (typeof on !== "boolean") return { ok: true };
  const r = await supabase.from("funds").update({ top_up: on }).eq("id", fundId);
  return r.error && on ? { error: NEEDS_UPDATE } : { ok: true };
}

/** What a linked fund is fed by: each line that belongs to it, with the budget it is in. */
export interface FedBy {
  line: string;
  budget: string;
  amount: string;
}
export function fedBy(
  fundId: string,
  lines: readonly { name: string; feedsSavings: boolean; fundId?: string | null; planId?: string | null; rule: string; amount?: number | null; amountSecond?: number | null; pctBp?: number | null; cutoff: string; isDraft?: boolean }[],
  plans: readonly { id: string; name: string }[],
  peso: (centavos: number) => string,
): FedBy[] {
  return lines
    .filter((l) => l.fundId === fundId && l.feedsSavings && l.rule !== "rest" && !l.isDraft)
    .map((l) => ({
      line: l.name,
      budget: l.planId ? (plans.find((p) => p.id === l.planId)?.name ?? "Another budget") : "Normal budget",
      amount: l.rule === "pct" ? `${(l.pctBp ?? 0) / 100}% of take-home` : `${peso(l.cutoff === "both" ? (l.amount ?? 0) + (l.amountSecond ?? l.amount ?? 0) : (l.amount ?? 0))} a month`,
    }));
}
