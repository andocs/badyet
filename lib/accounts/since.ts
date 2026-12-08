import { money, sum, type Money } from "@/lib/domain/money";

interface Row {
  occurred_at: string;
  amount: number;
  status: "pending" | "confirmed" | "ignored";
}

/**
 * What happened to one account since its balance was last confirmed (`asOf`, or all of it with none): the confirmed rows newest first,
 * the money out (zero or less) and in, and the total still pending (null when nothing is), which no balance counts.
 */
export function sinceCheck<T extends Row>(rows: readonly T[], asOf: string | null): { rows: T[]; out: Money; in: Money; pending: Money | null } {
  const from = asOf === null ? Number.NEGATIVE_INFINITY : Date.parse(asOf);
  const after = rows.filter((r) => r.status === "confirmed" && Date.parse(r.occurred_at) > from).sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at));
  const waiting = rows.filter((r) => r.status === "pending");
  return {
    rows: after,
    out: sum(after.filter((r) => r.amount < 0).map((r) => money(r.amount))),
    in: sum(after.filter((r) => r.amount > 0).map((r) => money(r.amount))),
    pending: waiting.length > 0 ? sum(waiting.map((r) => money(r.amount))) : null,
  };
}
