import type { SupabaseClient } from "@supabase/supabase-js";

type Row = Record<string, unknown>;

/**
 * A database where every request takes one round, to count how many a screen waits through one after another. Requests made together
 * share a round. Filters are ignored: each table answers with its rows (the first of them for a single-row read).
 */
export function countRounds(tables: Record<string, Row[]> = {}) {
  let round = 0;
  let requests = 0;
  let pending: (() => void)[] = [];
  let scheduled = false;
  const wait = () =>
    new Promise<void>((resolve) => {
      pending.push(resolve);
      requests += 1;
      if (scheduled) return;
      scheduled = true;
      // Runs once everything that can start without an answer has started.
      setTimeout(() => {
        scheduled = false;
        round += 1;
        const now = pending;
        pending = [];
        now.forEach((r) => r());
      }, 0);
    });
  const from = (name: string) => {
    const table = tables[name] ?? [];
    const answer = async (one: boolean) => {
      await wait();
      return { data: one ? (table[0] ?? null) : table, error: null };
    };
    const q: Record<string, unknown> = new Proxy(
      {},
      {
        get: (_, key: string) => {
          if (key === "then") return (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => answer(false).then(ok, bad);
          if (key === "maybeSingle" || key === "single") return () => answer(true);
          return () => q;
        },
      },
    );
    return q;
  };
  return { client: { from } as unknown as SupabaseClient, rounds: () => round, requests: () => requests };
}
