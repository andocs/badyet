import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureLendingCategory } from "@/lib/capture/transfer-category";
import { isoDate, type IsoDate } from "@/lib/domain/dates";
import { parsePesos } from "@/lib/domain/money";
import { manilaDate } from "@/lib/now/summary";
import { refundsOf } from "@/lib/refunds/write";
import { isLoanTxn, type Env, type Result } from "./write";

/**
 * Split a bill you paid. The payment stays spending for your share only; each other share becomes its own entry out of the same
 * account, filed as a loan, so the account still drops by the full amount and their paybacks are not income.
 */
export interface SplitRow {
  name: string;
  /** As typed. Empty = an equal share of the whole bill. */
  amount: string;
}

export interface SplitShare {
  borrower: string;
  /** Centavos. */
  amount: number;
}

const MAX_PEOPLE = 20;

/** Days after the bill that a share is expected back, until you pick another day. */
export const splitDue = (today: IsoDate): IsoDate => isoDate(new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10));

/** What each person owes and what is left for you. `total` is centavos, above zero. */
export function sharesOf(total: number, rows: SplitRow[]): { shares: SplitShare[]; mine: number } | { error: string } {
  if (rows.length === 0 || rows.length > MAX_PEOPLE) return { error: `Add 1 to ${MAX_PEOPLE} people to split with.` };
  const equal = Math.floor(total / (rows.length + 1));
  const shares: SplitShare[] = [];
  for (const row of rows) {
    const borrower = row.name.trim().replace(/\s+/g, " ").slice(0, 80);
    if (!borrower) return { error: "Name each person you are splitting with." };
    const amount = row.amount.trim() === "" ? equal : parsePesos(row.amount.trim());
    if (amount === undefined || amount <= 0) return { error: `Enter what ${borrower} owes, like 500 or 1,250.50.` };
    shares.push({ borrower, amount });
  }
  const mine = total - shares.reduce((s, x) => s + x.amount, 0);
  return mine > 0 ? { shares, mine } : { error: "Their shares must add up to less than the bill. If none of it was yours, file it as Lending." };
}

interface Bill { id: string; account_id: string; occurred_at: string; amount: number; kind: string; status: string; merchant: string | null; transfer_peer_id: string | null }

const FAILED = "Could not split that. Try again.";

export async function splitBill(supabase: SupabaseClient, input: { txnId: string; rows: SplitRow[]; dueOn: string }, env: Env): Promise<Result> {
  const found = await supabase.from("transactions").select("id, account_id, occurred_at, amount, kind, status, merchant, transfer_peer_id").eq("id", input.txnId).maybeSingle();
  const bill = found.data as Bill | null;
  if (!bill || bill.status === "ignored") return { error: "That transaction was not found." };
  if (bill.kind !== "expense" || bill.amount >= 0 || bill.transfer_peer_id) return { error: "Only spending can be split." };
  if (await isLoanTxn(supabase, bill.id)) return { error: "That one is already part of a loan." };

  const split = sharesOf(-bill.amount, input.rows);
  if ("error" in split) return split;
  if ((await refundsOf(supabase, bill.id)).total > split.mine) return { error: "More has been refunded on this purchase than your share." };
  let dueOn: IsoDate;
  try {
    dueOn = isoDate(input.dueOn);
  } catch {
    return { error: "Pick the day you expect to be paid back." };
  }
  const paidOn = manilaDate(bill.occurred_at);
  if (dueOn < paidOn) return { error: "The expected date is before the day you paid." };

  const category = await ensureLendingCategory(supabase);
  if (!category) return { error: FAILED };
  const now = new Date().toISOString();
  const note = `Share of ${bill.merchant ?? "a bill"}`.slice(0, 200);
  const parts = split.shares.map((s) => ({ ...s, txnId: env.newId() }));

  // Same account and time as the bill, so balances (and any balance you entered in between) come out as before.
  const entries = await supabase.from("transactions").insert(
    parts.map((p) => ({ id: p.txnId, account_id: bill.account_id, occurred_at: bill.occurred_at, amount: -p.amount, merchant: p.borrower, note, kind: "transfer", category_id: category, source: "manual", status: "confirmed", confirmed_at: now })),
  );
  if (entries.error) return { error: FAILED };
  const ids = parts.map((p) => p.txnId);
  const undo = async () => {
    await supabase.from("loans").delete().in("txn_id", ids);
    await supabase.from("transactions").delete().in("id", ids);
  };
  // txn_added stays false: removing such a loan must keep the money (it goes back to the Inbox), not delete it.
  const loans = await supabase.from("loans").insert(
    parts.map((p) => ({ id: env.newId(), borrower: p.borrower, amount: p.amount, lent_on: paidOn, due_on: dueOn, from_kind: "none", from_ref: null, from_name: null, account_id: bill.account_id, txn_id: p.txnId, txn_added: false, note })),
  );
  if (loans.error) {
    await undo();
    return { error: FAILED };
  }
  // Matching the old amount stops a double tap from taking the shares off twice.
  const mine = await supabase.from("transactions").update({ amount: -split.mine, status: "confirmed", confirmed_at: now }).eq("id", bill.id).eq("amount", bill.amount).select("id");
  if (mine.error || (mine.data ?? []).length === 0) {
    await undo();
    return { error: FAILED };
  }
  return { ok: true };
}
