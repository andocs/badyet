"use server";

import { revalidatePath } from "next/cache";
import { parsePesos } from "@/lib/domain/money";
import { requireAuthed } from "@/lib/auth/require";
import { markBillSent, undoBillSent } from "@/lib/bills/send";
import { recordPay, saveNowCategories } from "@/lib/pay/payday";
import { isoDate } from "@/lib/domain/dates";
import { splitBill } from "@/lib/lending/split";
import { todayManila } from "@/lib/plans/validate";
import { checkDraft, type BillDraft, type DraftCheck } from "@/lib/split/draft";
import { loadLoanAccounts } from "@/lib/installments/accounts";
import { loadLendingContext } from "@/lib/lending/context";
import { outstandingOf } from "@/lib/lending/model";
import { loadRefunds } from "@/lib/refunds/data";
import { applyRefund, planRefund } from "@/lib/refunds/write";
import { stackCards } from "@/components/v13/split/stack";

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
  let split: Extract<DraftCheck, { ok: true }> | null = null;
  const splitRaw = String(formData.get("split") ?? "");
  if (splitRaw !== "") {
    let checked: DraftCheck;
    try {
      checked = checkDraft(JSON.parse(splitRaw) as BillDraft, amount);
    } catch {
      return { error: "Could not read the split. Try again." };
    }
    if ("error" in checked) return { error: checked.error };
    split = checked;
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const { error } = await supabase.from("transactions").insert({
    id,
    account_id: account,
    occurred_at: now,
    // Splitting: only what you paid left your account. The shares owed to you come off it next.
    amount: -(split?.paidByYou ?? amount),
    merchant,
    kind: "expense",
    category_id: category,
    source: "manual",
    status: "confirmed",
    confirmed_at: now,
  });
  if (error) return { error: "Could not save that. Try again." };

  if (split && split.rows.length > 0) {
    const done = await splitBill(supabase, { txnId: id, rows: split.rows, dueOn: split.dueOn }, { today: isoDate(todayManila()), newId: () => crypto.randomUUID() });
    if ("error" in done) {
      // Take the expense back out, so saving again cannot record it twice.
      await supabase.from("transactions").delete().eq("id", id);
      return { error: done.error };
    }
    revalidatePath("/lending");
  }

  for (const path of ["/", "/inbox", "/accounts", "/budget"]) revalidatePath(path);
  return { ok: true };
}

/** What the Quick add sheet needs beyond account and category names. Read when it opens, so no other page pays for it. */
export async function quickAddData() {
  const supabase = await requireAuthed();
  const [accounts, refunds, lending] = await Promise.all([
    loadLoanAccounts(supabase),
    loadRefunds(supabase),
    // Lending is extra: without it the sheet still records spending.
    loadLendingContext(supabase).catch(() => null),
  ]);
  const ready = lending?.ready ? lending : null;
  return {
    cards: stackCards(accounts),
    refunds,
    loans: (ready?.openLoans ?? []).map((l) => ({ id: l.id, borrower: l.borrower, owed: outstandingOf(l) as number, dueOn: l.dueOn })),
    people: ready?.lend.people ?? [],
    paydays: ready?.lend.paydays ?? null,
    lending: ready !== null,
    today: todayManila(),
  };
}

/** Quick add, Refund: money back dated now, filed against its purchase (or a category) by the same code as the Inbox. */
export async function quickRefund(input: { accountId: string; amount: string; purchaseId: string | null; categoryId: string | null; merchant: string | null }): Promise<AddExpenseState> {
  const supabase = await requireAuthed();
  const amount = parsePesos(input.amount);
  if (amount === undefined || amount <= 0 || amount > MAX_CENTAVOS) return { error: "Enter an amount above zero, like 250 or 1,250.50." };
  if (!UUID.test(input.accountId)) return { error: "Pick an account." };
  const owned = await supabase.from("accounts").select("id").eq("id", input.accountId).is("archived_at", null).maybeSingle();
  if (!owned.data) return { error: "That account was not found." };

  const id = crypto.randomUUID();
  // Waiting until the refund checks pass, so it never counts as income.
  const added = await supabase.from("transactions").insert({ id, account_id: input.accountId, occurred_at: new Date().toISOString(), amount, merchant: input.merchant?.trim().slice(0, 80) || null, kind: "income", source: "manual", status: "pending" });
  if (added.error) return { error: "Could not save that. Try again." };
  const plan = await planRefund(supabase, { txnId: id, purchaseId: input.purchaseId, categoryId: input.categoryId });
  const done = "error" in plan ? plan : await applyRefund(supabase, plan);
  // Only a row that is still waiting is taken back out; a saved refund stays.
  if ("error" in done) await supabase.from("transactions").delete().eq("id", id).eq("status", "pending");
  for (const path of ["/", "/inbox", "/accounts", "/budget", "/funds", "/forecast"]) revalidatePath(path);
  return "error" in done ? { error: done.error } : { ok: true };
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
