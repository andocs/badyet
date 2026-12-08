"use server";

import { revalidatePath } from "next/cache";
import { splitTransfer } from "@/lib/inbox/split-transfer";
import { requireAuthed } from "@/lib/auth/require";
import type { FormState } from "@/lib/form-state";
import { resolveHeldRow } from "@/lib/capture/held";
import { addOtherSide, checkOtherAccount } from "@/lib/capture/other-side";
import { CARD_PAYMENT_CATEGORY, CARD_PAYMENT_HOW, isMoveCategory } from "@/lib/capture/transfer-category";
import { normalizePattern } from "@/lib/inbox/rules";
import { transferHoldUntil, type HoldAccount } from "@/lib/capture/hold";
import { editTransaction, type EditInput } from "@/lib/inbox/edit";
import { confirmRefund, refundsOf, undoRefund, type RefundInput } from "@/lib/refunds/write";
import { isoDate } from "@/lib/domain/dates";
import { todayManila } from "@/lib/plans/validate";

const manilaTime = (ms: number) => new Date(ms).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refresh = () => {
  revalidatePath("/inbox");
  revalidatePath("/");
  revalidatePath("/accounts");
};

/**
 * Confirms a pending row. A normal row needs a category; a transfer does not, and confirming one also confirms its other leg.
 * With `rule`, "always put this merchant under this category" is saved. Only confirmed rows move balances.
 */
export async function confirmTransaction(input: { id: string; categoryId: string | null; rule: boolean; note: string; billId?: string | null; asTransfer?: boolean; otherAccountId?: string | null }): Promise<FormState> {
  const supabase = await requireAuthed();
  if (!UUID.test(input.id)) return { error: "That transaction was not found." };
  const row = await supabase.from("transactions").select("id, kind, status, merchant, transfer_peer_id, account_id, occurred_at, source, amount").eq("id", input.id).maybeSingle();
  if (!row.data || row.data.status !== "pending") return { error: "That one is no longer waiting." };

  // "Pays a bill": the payment marks that bill sent for the cutoff. Only money going out can pay one.
  let billId: string | null = null;
  if (input.billId) {
    if (!UUID.test(input.billId) || Number(row.data.amount) >= 0) return { error: "That bill was not found." };
    const line = await supabase.from("budget_lines_v2").select("id").eq("id", input.billId).not("account_id", "is", null).maybeSingle();
    if (!line.data) return { error: "That bill was not found." };
    billId = input.billId;
  }

  const isTransfer = row.data.kind === "transfer";
  let categoryId: string | null = null;
  // Picking the Transfer category says it was a move between your own accounts, so it stops counting as spending or income.
  let becomesTransfer = false;
  if (!isTransfer && input.asTransfer === true) {
    // The Transfer button: a move between your own accounts. It needs no category.
    becomesTransfer = true;
  } else if (!isTransfer) {
    if (!input.categoryId || !UUID.test(input.categoryId)) return { error: "Pick a category first." };
    const cat = await supabase.from("categories").select("id, name").eq("id", input.categoryId).maybeSingle();
    if (!cat.data) return { error: "That category was not found." };
    categoryId = input.categoryId;
    if (cat.data.name === CARD_PAYMENT_CATEGORY) return { error: CARD_PAYMENT_HOW };
    becomesTransfer = isMoveCategory(cat.data.name as string);
    // A transfer-looking item waits a few minutes for its other side before it can count as spending or income.
    if (!becomesTransfer) {
      const accts = await supabase.from("accounts").select("id, name, institution").is("archived_at", null);
      const until = transferHoldUntil(
        { status: row.data.status, kind: row.data.kind, source: row.data.source, occurredAt: row.data.occurred_at, counterparty: row.data.merchant, accountId: row.data.account_id },
        (accts.data ?? []) as HoldAccount[],
        Date.now(),
      );
      if (until !== null) return { error: `This may be a transfer between your accounts. Wait until ${manilaTime(until)} for the other side, or confirm it as a transfer.` };
    }
  }

  // "Other account": checked before anything changes, then the missing side is added after confirming.
  const other = becomesTransfer && !row.data.transfer_peer_id ? (input.otherAccountId ?? null) : null;
  if (other) {
    const ok = await checkOtherAccount(supabase, row.data.account_id as string, other);
    if ("error" in ok) return { error: ok.error };
  }

  const now = new Date().toISOString();
  const note = input.note.trim().slice(0, 200) || null;
  const ids = [row.data.id as string, ...(isTransfer && row.data.transfer_peer_id ? [row.data.transfer_peer_id as string] : [])];
  const upd = await supabase.from("transactions").update({ status: "confirmed", confirmed_at: now, category_id: categoryId, note, ...(becomesTransfer ? { kind: "transfer" } : row.data.kind === "expense" && Number(row.data.amount) > 0 ? { kind: "income" } : {}) }).in("id", ids).eq("status", "pending");
  if (upd.error) return { error: "Could not confirm that. Try again." };
  if (other) {
    const done = await addOtherSide(supabase, { id: row.data.id as string, otherAccountId: other, newId: crypto.randomUUID() });
    if ("error" in done) {
      refresh();
      return { error: done.error };
    }
  }
  if (billId) {
    const link = await supabase.from("transactions").update({ budget_line_id: billId }).eq("id", row.data.id);
    if (link.error) return { error: "Confirmed, but it was not linked to the bill. Mark the bill sent on Now." };
  }

  const pattern = normalizePattern(row.data.merchant as string | null);
  if (input.rule && categoryId && pattern) {
    const exists = await supabase.from("merchant_rules").select("id").ilike("pattern", pattern.replace(/[%_\\]/g, "\\$&")).eq("category_id", categoryId).maybeSingle();
    if (!exists.data) await supabase.from("merchant_rules").insert({ pattern, category_id: categoryId, priority: 0 });
  }
  refresh();
  return { ok: true };
}

/** Answers a capture the phone held because no account claimed it: which account, where the money went or came from, and the category. It is confirmed at once. */
export async function resolveHeldCapture(input: { hash: string; accountId: string | null; otherAccountId: string | null; categoryId: string | null }): Promise<FormState> {
  const supabase = await requireAuthed();
  if (typeof input.hash !== "string" || input.hash.length < 8 || input.hash.length > 128) return { error: "That capture was not found." };
  if (input.otherAccountId !== null && !UUID.test(input.otherAccountId)) return { error: "Pick an account from the list." };
  let otherName: string | null = null;
  if (input.accountId && input.otherAccountId) {
    const o = await supabase.from("accounts").select("name").eq("id", input.otherAccountId).is("archived_at", null).maybeSingle();
    otherName = (o.data?.name as string | undefined) ?? null;
  }
  if (input.categoryId !== null && !UUID.test(input.categoryId)) return { error: "Pick a category from the list." };
  const r = await resolveHeldRow(supabase, { hash: input.hash, accountId: input.accountId, otherName, otherAccountId: otherName ? input.otherAccountId : null, categoryId: input.categoryId });
  if ("error" in r) return { error: r.error };
  refresh();
  return { ok: true };
}

/**
 * Changes an Inbox item (pending or confirmed): name, amount, direction, account, date and time, note. With `transferTo` it is
 * filed as a transfer: an account of yours on the other side, or null for only this side.
 */
export async function editInboxItem(input: EditInput & { transferTo?: string | null }): Promise<FormState> {
  const supabase = await requireAuthed();
  const { transferTo, ...edit } = input;
  // Checked before anything changes.
  if (transferTo !== undefined) {
    if (!UUID.test(edit.id)) return { error: "That item was not found." };
    if (transferTo !== null) {
      const ok = await checkOtherAccount(supabase, edit.accountId, transferTo);
      if ("error" in ok) return { error: ok.error };
    }
    if ((await refundsOf(supabase, edit.id)).ids.length > 0) return { error: "This purchase has a refund. Open the refund and choose Not a refund first." };
  }
  let r: { error: string } | { ok: true } = await editTransaction(supabase, edit, { today: isoDate(todayManila()), newId: () => crypto.randomUUID() });
  if (!("error" in r) && transferTo !== undefined) {
    const moved = await supabase.from("transactions").update({ kind: "transfer", category_id: null, budget_line_id: null }).eq("id", edit.id).is("transfer_peer_id", null);
    if (moved.error) r = { error: "Your other changes were saved, but it was not filed as a transfer." };
    else if (transferTo !== null) r = await addOtherSide(supabase, { id: edit.id, otherAccountId: transferTo, newId: crypto.randomUUID() });
  }
  // A loan edit also changes the budget, funds and forecast.
  for (const path of ["/lending", "/budget", "/funds", "/forecast", "/bonuses"]) revalidatePath(path);
  refresh();
  return "error" in r ? { error: r.error } : { ok: true };
}

/** Money coming in that gives back a purchase (which may still be waiting), or goes back to a category. */
export async function confirmAsRefund(input: Omit<RefundInput, "auto">): Promise<FormState> {
  const supabase = await requireAuthed();
  const r = await confirmRefund(supabase, { txnId: input.txnId, purchaseId: input.purchaseId, categoryId: input.categoryId, note: input.note });
  for (const path of ["/budget", "/funds", "/forecast"]) revalidatePath(path);
  refresh();
  return "error" in r ? { error: r.error } : { ok: true };
}

/** "These are two transactions": the transfer is undone and its sides wait in To check again. */
export async function splitPair(id: string): Promise<{ error?: string; removed?: boolean }> {
  const supabase = await requireAuthed();
  const r = await splitTransfer(supabase, id);
  for (const path of ["/accounts", "/budget", "/funds", "/forecast"]) revalidatePath(path);
  refresh();
  return "error" in r ? { error: r.error } : { removed: r.removed };
}

/** "Not a refund": it waits again as money in. */
export async function notARefund(id: string): Promise<FormState> {
  const supabase = await requireAuthed();
  const r = await undoRefund(supabase, id);
  for (const path of ["/budget", "/funds", "/forecast"]) revalidatePath(path);
  refresh();
  return "error" in r ? { error: r.error } : { ok: true };
}

/** "Not mine": the row is ignored. It never counts and no longer shows. */
export async function ignoreTransaction(id: string): Promise<FormState> {
  const supabase = await requireAuthed();
  if (!UUID.test(id)) return { error: "That transaction was not found." };
  const row = await supabase.from("transactions").select("id, kind, status, transfer_peer_id").eq("id", id).maybeSingle();
  if (!row.data || row.data.status !== "pending") return { error: "That one is no longer waiting." };
  const ids = [row.data.id as string, ...(row.data.kind === "transfer" && row.data.transfer_peer_id ? [row.data.transfer_peer_id as string] : [])];
  const upd = await supabase.from("transactions").update({ status: "ignored" }).in("id", ids).eq("status", "pending");
  if (upd.error) return { error: "Could not update that. Try again." };
  refresh();
  return { ok: true };
}
