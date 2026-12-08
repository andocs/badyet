import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;

/** Just enough of the database client for editing: filters, one row or many, insert, update and delete. */
export function fakeDb(tables: Record<string, Row[]>): SupabaseClient {
  const from = (name: string) => {
    const table = (tables[name] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let action: "select" | "update" | "delete" | "insert" = "select";
    let values: Row = {};
    const run = () => {
      const hit = table.filter((r) => filters.every((f) => f(r)));
      if (action === "update") hit.forEach((r) => Object.assign(r, values));
      if (action === "delete") for (const r of hit) table.splice(table.indexOf(r), 1);
      if (action === "insert") {
        return (Array.isArray(values) ? (values as Row[]) : [values]).map((v) => {
          const row = { id: `new-${table.length}`, ...v };
          table.push(row);
          return row;
        });
      }
      return hit.map((r) => ({ ...r }));
    };
    const q = {
      select: () => q,
      limit: () => q,
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
      lt: (k: string, v: number) => (filters.push((r) => (r[k] as number) < v), q),
      gt: (k: string, v: number) => (filters.push((r) => (r[k] as number) > v), q),
      gte: (k: string, v: string) => (filters.push((r) => String(r[k]) >= v), q),
      lte: (k: string, v: string) => (filters.push((r) => String(r[k]) <= v), q),
      not: (k: string) => (filters.push((r) => (r[k] ?? null) !== null), q),
      order: () => q,
      // Without wildcards this is a match that ignores case, which is all the app asks of it.
      ilike: (k: string, v: string) => (filters.push((r) => String(r[k]).toLowerCase() === v.toLowerCase()), q),
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      update: (v: Row) => ((action = "update"), (values = v), q),
      delete: () => ((action = "delete"), q),
      insert: (v: Row) => ((action = "insert"), (values = v), q),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      single: async () => ({ data: run()[0] ?? null, error: null }),
      then: (resolve: (r: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: run(), error: null }).then(resolve),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

