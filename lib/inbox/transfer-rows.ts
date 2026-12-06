/** The two sides of one transfer are shown as a single row. Shared by the web and phone Inbox. */

export interface Mergeable {
  id: string;
  /** Centavos, negative = money out. */
  amount: number;
  kind: "expense" | "income" | "transfer";
  status: "pending" | "confirmed";
  account: string;
  /** The other side's id, when this is one side of a transfer. */
  peerId?: string | null;
  source: string;
}

export interface ActivityRow<T> {
  /** The item the row opens: for a merged transfer, the side the money left. */
  t: T;
  /** Set when both sides are in this one row: the side the money arrived. */
  into: T | null;
}

/**
 * Both sides of a transfer become one row, in the place of whichever comes first, when both are waiting or both are confirmed. One
 * waiting and one confirmed, or an other side that is not in the list, stay as they are.
 */
export function mergeTransfers<T extends Mergeable>(txns: readonly T[]): ActivityRow<T>[] {
  const byId = new Map(txns.map((t) => [t.id, t]));
  const done = new Set<string>();
  const out: ActivityRow<T>[] = [];
  for (const t of txns) {
    if (done.has(t.id)) continue;
    const peer = t.peerId ? byId.get(t.peerId) : undefined;
    const pair = peer && peer.peerId === t.id && t.kind === "transfer" && peer.kind === "transfer" && t.status === peer.status && t.amount < 0 !== peer.amount < 0;
    if (!pair) {
      out.push({ t, into: null });
      continue;
    }
    done.add(peer.id);
    out.push(t.amount < 0 ? { t, into: peer } : { t: peer, into: t });
  }
  return out;
}

/** Where captured items say they came from, as the Inbox words it. A move you entered yourself is not one to split. */
const CAPTURED = new Set(["Notification", "Import"]);

/** Whether the app joined these (or added one side) from messages, so you can say it got that wrong. */
export function canSplit<T extends Mergeable>(t: T, txns: readonly T[]): boolean {
  const peer = t.peerId ? txns.find((x) => x.id === t.peerId) : undefined;
  return !!peer && t.kind === "transfer" && t.status === "confirmed" && peer.status === "confirmed" && CAPTURED.has(t.source) && CAPTURED.has(peer.source);
}
