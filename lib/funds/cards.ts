import type { SupabaseClient } from "@supabase/supabase-js";
import { isoDate, type IsoDate } from "@/lib/domain/dates";
import { todayManila } from "@/lib/plans/validate";
import { startBalances } from "@/lib/engine/funds";
import { loadLending } from "@/lib/lending/load";
import { fundLending } from "@/lib/lending/model";
import { fundOf, loadAccountBalances } from "./load";

/** A savings fund as the add-line sheet offers it. */
export interface FundOption {
  id: string;
  name: string;
  color: string | null;
  target: number | null;
  /** Saved so far. */
  balance: number;
}

export async function loadFundCards(supabase: SupabaseClient, today: IsoDate = isoDate(todayManila())): Promise<FundOption[]> {
  const [res, accounts, lending] = await Promise.all([
    supabase.from("funds").select("id, name, color, priority, rule, target, tranches, max_per_month, fixed_amount, reset_month, linked_account_id, share_bp, start_balance").is("archived_at", null).order("priority"),
    loadAccountBalances(supabase),
    loadLending(supabase),
  ]);
  const rows = (res.data ?? []) as (Parameters<typeof fundOf>[0] & { color: string | null })[];
  const funds = rows.map(fundOf);
  const { balances } = fundLending(funds, startBalances(funds, accounts), lending.loans, lending.outside, today);
  return rows.map((f) => ({ id: f.id, name: f.name, color: f.color, target: f.target, balance: balances[f.id] ?? 0 }));
}
