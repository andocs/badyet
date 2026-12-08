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

const PAGE = 1000;

/** Your credit cards with their billing periods. `goalsReady` is false until the card-goals migration has been run. */
export async function loadCards(supabase: SupabaseClient, today: IsoDate): Promise<{ cards: Card[]; goalsReady: boolean }> {
  const acct = await supabase.from("accounts").select("id, name, credit_limit, statement_day, due_day").eq("kind", "credit").is("archived_at", null).order("sort").order("created_at");
  if (acct.error) throw new Error("Could not load your cards.");
  const accounts = (acct.data ?? []) as AccountRow[];
  if (accounts.length === 0) return { cards: [], goalsReady: true };
  const ids = accounts.map((a) => a.id);

  const [goalRes, anchorRes] = await Promise.all([
    supabase.from("accounts").select("id, warn_pct, spend_target, spend_target_since").in("id", ids),
    supabase.from("balance_anchors").select("account_id, as_of, amount").in("account_id", ids),
  ]);
  if (anchorRes.error) throw new Error("Could not load your cards.");
  const goals = new Map((goalRes.error ? [] : ((goalRes.data ?? []) as GoalRow[])).map((g) => [g.id, g]));
  const anchors = (anchorRes.data ?? []) as { account_id: string; as_of: string; amount: number }[];

  // Far enough back for seven periods, for every card's latest entered balance, and for a spend target's start.
  const latest = ids.map((id) => anchors.filter((a) => a.account_id === id).map((a) => a.as_of).sort().pop()).filter((x): x is string => !!x);
  const since = [`${makeDate(addMonths(monthOf(today), -8), 1)}T00:00:00+08:00`, ...latest, ...[...goals.values()].flatMap((g) => (g.spend_target_since ? [`${g.spend_target_since}T00:00:00+08:00`] : []))]
    .map((x) => new Date(x).toISOString())
    .sort()[0]!;

  const txns: (CardTxn & { account_id: string })[] = [];
  for (let at = 0; ; at += PAGE) {
    const r = await supabase.from("transactions").select("id, account_id, occurred_at, amount, kind, status").in("account_id", ids).neq("status", "ignored").gte("occurred_at", since).order("occurred_at").order("id").range(at, at + PAGE - 1);
    if (r.error) throw new Error("Could not load your cards.");
    const rows = (r.data ?? []) as { account_id: string; occurred_at: string; amount: number; kind: string; status: string }[];
    txns.push(...rows.map((t) => ({ account_id: t.account_id, occurredAt: t.occurred_at, amount: t.amount, kind: t.kind, status: t.status })));
    if (rows.length < PAGE) break;
  }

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
    return { id: a.id, name: a.name, limit: a.credit_limit, statementDay: a.statement_day, dueDay: a.due_day, warnPct: goal?.warn_pct ?? null, target, targetSince, owed, towardTarget, periods };
  });
  return { cards, goalsReady: !goalRes.error };
}
