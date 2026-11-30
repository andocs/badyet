import type { SupabaseClient } from "@supabase/supabase-js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAPTURED = ["notification", "import"];
const FAILED = "Could not split that. Try again.";

interface Side {
  id: string;
  kind: string;
  status: string;
  source: string;
  amount: number;
  merchant: string | null;
  dedupe_hash: string | null;
  transfer_peer_id: string | null;
}

export type SplitResult = { ok: true; /** One side had no message of its own, so it was removed. */ removed: boolean } | { error: string };

/** A side the app added itself: no message ever described it. */
const madeByApp = (s: Side) => s.dedupe_hash === null && s.merchant === null;

/**
 * Undoes a transfer that should not have been one. Each side that came from its own message goes back to To check as money out or
 * money in, and is not matched up again. A side the app added itself is removed, since there was never a second transaction.
 */
export async function splitTransfer(supabase: SupabaseClient, id: string): Promise<SplitResult> {
  const columns = "id, kind, status, source, amount, merchant, dedupe_hash, transfer_peer_id";
  if (!UUID.test(id)) return { error: "That transaction was not found." };
  const first = (await supabase.from("transactions").select(columns).eq("id", id).maybeSingle()).data as Side | null;
  if (!first || first.kind !== "transfer" || first.status !== "confirmed" || !first.transfer_peer_id) return { error: "That is no longer a transfer." };
  const second = (await supabase.from("transactions").select(columns).eq("id", first.transfer_peer_id).maybeSingle()).data as Side | null;
  if (!second || second.transfer_peer_id !== first.id) return { error: "The other side of that transfer was not found." };
  if (![first, second].every((s) => CAPTURED.includes(s.source))) return { error: "You entered this move yourself, so there is nothing to split. Edit it instead." };
  if (madeByApp(first) && madeByApp(second)) return { error: "Neither side came from a message. Edit it instead." };

  // Checked before anything changes: without the database update, a split would be matched up again.
  const ready = await supabase.from("transactions").select("pair_skip").limit(1);
  if (ready.error) return { error: "Splitting needs the latest database update (the rev-69 migration)." };

  for (const side of [first, second]) {
    const change = madeByApp(side)
      ? { status: "ignored", transfer_peer_id: null, pair_skip: true }
      : { status: "pending", confirmed_at: null, kind: side.amount < 0 ? "expense" : "income", category_id: null, budget_line_id: null, transfer_peer_id: null, pair_skip: true };
    const r = await supabase.from("transactions").update(change).eq("id", side.id);
    if (r.error) return { error: FAILED };
  }
  return { ok: true, removed: madeByApp(first) || madeByApp(second) };
}

/** Transactions you split since `since`, which matching must leave alone. None before the database update. */
export async function splitIds(supabase: SupabaseClient, since: string): Promise<Set<string>> {
  const r = await supabase.from("transactions").select("id, pair_skip").eq("pair_skip", true).gte("occurred_at", since);
  return new Set(r.error ? [] : ((r.data ?? []) as { id: string; pair_skip?: boolean }[]).filter((x) => x.pair_skip === true).map((x) => x.id));
}
