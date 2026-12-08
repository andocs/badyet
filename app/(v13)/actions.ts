"use server";

import { revalidatePath } from "next/cache";
import { parsePesos } from "@/lib/domain/money";
import { requireAuthed } from "@/lib/auth/require";
import { markBillSent, undoBillSent } from "@/lib/bills/send";
import { recordPay, saveNowCategories } from "@/lib/pay/payday";
import { isoDate } from "@/lib/domain/dates";
import { sharesOf, splitBill, type SplitRow } from "@/lib/lending/split";
import { todayManila } from "@/lib/plans/validate";

export interface AddExpenseState {
  ok?: boolean;
  error?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CENTAVOS = 100_000_000_000;

/** Quick add: one confirmed expense, dated now. Checks the login itself; row-level security is the final guard. */
export async function addExpense(_prev: AddExpenseState, formData: FormData): Promise<AddExpenseState> {
  const supabase = await requireAuthed();

  const amount = parsePesos(String(formData.get("amount") ?? ""));
  if (amount === undefined || amount <= 0) return { error: "Enter an amount above zero, like 250 or 1,250.50." };
  if (amount > MAX_CENTAVOS) return { error: "That amount is too large." };

  const account = String(formData.get("account") ?? "");
  if (!UUID.test(account)) return { error: "Pick an account." };
  const categoryRaw = String(formData.get("category") ?? "");
  const category = categoryRaw === "" ? null : categoryRaw;
  if (category !== null && !UUID.test(category)) return { error: "Pick a category from the list." };
  const merchant = String(formData.get("merchant") ?? "").trim().slice(0, 80) || null;

  // The policies only check the account; confirm the category is the user's own too (RLS hides other people's rows).
  const owned = await supabase.from("accounts").select("id").eq("id", account).is("archived_at", null).maybeSingle();
  if (!owned.data) return { error: "That account was not found." };
  if (category !== null) {
    const cat = await supabase.from("categories").select("id").eq("id", category).maybeSingle();
    if (!cat.data) return { error: "That category was not found." };
  }

  // A split is checked before the expense is saved, so a mistake saves nothing.
  let rows: SplitRow[] | null = null;
  const splitRaw = String(formData.get("split") ?? "");
  if (splitRaw !== "") {
    try {
      rows = (JSON.parse(splitRaw) as SplitRow[]).map((r) => ({ name: String(r.name), amount: String(r.amount) }));
    } catch {
      return { error: "Could not read the split. Try again." };
    }
    const shares = sharesOf(amount, rows);
    if ("error" in shares) return { error: shares.error };
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const { error } = await supabase.from("transactions").insert({
    id,
    account_id: account,
    occurred_at: now,
    amount: -amount,
    merchant,
    kind: "expense",
    category_id: category,
    source: "manual",
    status: "confirmed",
    confirmed_at: now,
  });
  if (error) return { error: "Could not save that. Try again." };

  if (rows) {
    const split = await splitBill(supabase, { txnId: id, rows, dueOn: String(formData.get("splitDue") ?? "") }, { today: isoDate(todayManila()), newId: () => crypto.randomUUID() });
    if ("error" in split) {
      // Take the expense back out, so saving again cannot record it twice.
      await supabase.from("transactions").delete().eq("id", id);
      return { error: split.error };
    }
    for (const path of ["/inbox", "/lending", "/accounts", "/budget"]) revalidatePath(path);
  }

  revalidatePath("/");
  return { ok: true };
}

const billsChanged = () => {
  revalidatePath("/");
  revalidatePath("/budget");
  revalidatePath("/accounts");
  revalidatePath("/inbox");
};

/** Marks a bill sent for the cutoff from the Now page. */
export async function sendBill(input: { lineId: string; from: string; amount: string }): Promise<AddExpenseState> {
  const supabase = await requireAuthed();
  const r = await markBillSent(supabase, input);
  if ("error" in r) return { error: r.error };
  billsChanged();
  return { ok: true };
}

/** Payday: the pay came in. Recorded as income on that account, which is remembered for next time. */
export async function payArrived(input: { accountId: string; amount: string }): Promise<AddExpenseState> {
  const supabase = await requireAuthed();
  const r = await recordPay(supabase, input);
  if ("error" in r) return { error: r.error };
  revalidatePath("/");
  revalidatePath("/accounts");
  revalidatePath("/inbox");
  return { ok: true };
}

/** Which categories Planned vs spent shows on Now (null = all). */
export async function setNowCategories(ids: string[] | null): Promise<AddExpenseState> {
  const supabase = await requireAuthed();
  const r = await saveNowCategories(supabase, ids);
  if ("error" in r) return { error: r.error };
  revalidatePath("/");
  return { ok: true };
}

/** Undo for a bill marked sent. */
export async function unsendBill(txnId: string): Promise<AddExpenseState> {
  const supabase = await requireAuthed();
  const r = await undoBillSent(supabase, txnId);
  if ("error" in r) return { error: r.error };
  billsChanged();
  return { ok: true };
}
