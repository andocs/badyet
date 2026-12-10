import { applyHolidayChanges } from "@/lib/holidays/store";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addMonths, makeDate, monthOf, type IsoDate } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import { balanceNow } from "@/lib/engine/balances";
import { cardPeriods, cardTotals, type BillingPeriod, type CardAnchor, type CardTxn } from "./billing";

export interface Card {
  id: string;
  name: string;
  limit: number | null;
  statementDay: number | null;
  dueDay: number | null;
  /** Warn when what you owe reaches this share of the limit (null = 80). */
  warnPct: number | null;
  warnOn: boolean;
  /** Remind before the due date. */
  remindDue: boolean;
  /** Centavos to charge: in each billing period, or in total from `targetSince`. */
  target: number | null;
  targetSince: IsoDate | null;
  owed: number;
  /** Charged toward the target so far (0 when there is none). */
  towardTarget: number;
  /** Newest first. Empty until the card has a statement day. */
  periods: BillingPeriod[];
}

interface AccountRow { id: string; name: string; credit_limit: number | null; statement_day: number | null; due_day: number | null }
interface GoalRow { id: string; warn_pct: number | null; spend_target: number | null; spend_target_since: string | null }
interface FlagRow { id: string; remind_due: boolean; warn_on: boolean }
interface TxnRow { id: string; account_id: string; occurred_at: string; amount: number; kind: string; status: string; category_id: string | null; transfer_peer_id: string | null }

const PAGE = 1000;

/** The account name behind each payment's transfer peer. A name that cannot be looked up is just left out. */
async function paymentSources(supabase: SupabaseClient, rows: readonly TxnRow[]): Promise<Map<string, string>> {
  const peers = rows.filter((t) => t.amount > 0 && t.transfer_peer_id).map((t) => t.transfer_peer_id!);
  const out = new Map<string, string>();
  if (peers.length === 0) return out;
  const names = await supabase.from("accounts").select("id, name");
  const nameOf = new Map(((names.data ?? []) as { id: string; name: string }[]).map((a) => [a.id, a.name]));
  for (let at = 0; at < peers.length; at += 200) {
    const r = await supabase.from("transactions").select("id, account_id").in("id", peers.slice(at, at + 200));
    for (const p of (r.data ?? []) as { id: string; account_id: string }[]) {
      const name = nameOf.get(p.account_id);
      if (name) out.set(p.id, name);
    }
  }
  return out;
}

/** Your credit cards with their billing periods. `goalsReady` is false until the card-goals migration has been run. */
export async function loadCards(supabase: SupabaseClient, today: IsoDate): Promise<{ cards: Card[]; goalsReady: boolean }> {
  const [acct] = await Promise.all([supabase.from("accounts").select("id, name, credit_limit, statement_day, due_day").eq("kind", "credit").is("archived_at", null).order("sort").order("created_at"), applyHolidayChanges(supabase)]);
  if (acct.error) throw new Error("Could not load your cards.");
  const accounts = (acct.data ?? []) as AccountRow[];
  if (accounts.length === 0) return { cards: [], goalsReady: true };
  const ids = accounts.map((a) => a.id);

  // The goal and reminder columns are read on their own: each is missing until its migration has been run.
  const [goalRes, flagRes, anchorRes, categoryRes] = await Promise.all([
    supabase.from("accounts").select("id, warn_pct, spend_target, spend_target_since").in("id", ids),
    supabase.from("accounts").select("id, remind_due, warn_on").in("id", ids),
    supabase.from("balance_anchors").select("account_id, as_of, amount").in("account_id", ids),
    supabase.from("categories").select("id, name"),
  ]);
  if (anchorRes.error) throw new Error("Could not load your cards.");
  const goals = new Map((goalRes.error ? [] : ((goalRes.data ?? []) as GoalRow[])).map((g) => [g.id, g]));
  const flags = new Map((flagRes.error ? [] : ((flagRes.data ?? []) as FlagRow[])).map((f) => [f.id, f]));
  const categoryOf = new Map(((categoryRes.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const anchors = (anchorRes.data ?? []) as { account_id: string; as_of: string; amount: number }[];

  // Far enough back for seven periods, for every card's latest entered balance, and for a spend target's start.
  const latest = ids.map((id) => anchors.filter((a) => a.account_id === id).map((a) => a.as_of).sort().pop()).filter((x): x is string => !!x);
  const since = [`${makeDate(addMonths(monthOf(today), -8), 1)}T00:00:00+08:00`, ...latest, ...[...goals.values()].flatMap((g) => (g.spend_target_since ? [`${g.spend_target_since}T00:00:00+08:00`] : []))]
    .map((x) => new Date(x).toISOString())
    .sort()[0]!;

  const rows: TxnRow[] = [];
  for (let at = 0; ; at += PAGE) {
    const r = await supabase.from("transactions").select("id, account_id, occurred_at, amount, kind, status, category_id, transfer_peer_id").in("account_id", ids).neq("status", "ignored").gte("occurred_at", since).order("occurred_at").order("id").range(at, at + PAGE - 1);
    if (r.error) throw new Error("Could not load your cards.");
    const page = (r.data ?? []) as TxnRow[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  const sources = await paymentSources(supabase, rows);
  const txns: (CardTxn & { account_id: string })[] = rows.map((t) => ({
    account_id: t.account_id,
    occurredAt: t.occurred_at,
    amount: t.amount,
    kind: t.kind,
    status: t.status,
    category: t.category_id ? (categoryOf.get(t.category_id) ?? null) : null,
    from: t.transfer_peer_id ? (sources.get(t.transfer_peer_id) ?? null) : null,
  }));

  const cards = accounts.map((a): Card => {
    const own = txns.filter((t) => t.account_id === a.id);
    const marks: CardAnchor[] = anchors.filter((x) => x.account_id === a.id).map((x) => ({ asOf: x.as_of, amount: x.amount }));
    const balance = balanceNow(marks.map((m) => ({ asOf: m.asOf, amount: money(m.amount) })), own.map((t) => ({ occurredAt: t.occurredAt, amount: money(t.amount), status: t.status as "confirmed" })));
    const owed = Math.max(0, -balance);
    const periods = a.statement_day === null ? [] : cardPeriods({ today, statementDay: a.statement_day, dueDay: a.due_day, anchors: marks, txns: own, owedNow: owed });
    const goal = goals.get(a.id);
    const target = goal?.spend_target ?? null;
    const targetSince = (goal?.spend_target_since ?? null) as IsoDate | null;
    const towardTarget = target === null ? 0 : targetSince ? cardTotals(own, targetSince, today).spent : (periods[0]?.spent ?? 0);
    const flag = flags.get(a.id);
    return { id: a.id, name: a.name, limit: a.credit_limit, statementDay: a.statement_day, dueDay: a.due_day, warnPct: goal?.warn_pct ?? null, warnOn: flag?.warn_on ?? true, remindDue: flag?.remind_due ?? true, target, targetSince, owed, towardTarget, periods };
  });
  return { cards, goalsReady: !goalRes.error };
}
