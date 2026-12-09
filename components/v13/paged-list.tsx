"use client";

import { useState, type ReactNode } from "react";
import { Pager } from "./pager";

/** A list that shows `size` of its rows at a time. The rows are rendered by the caller, one <li> each. */
export function PagedList({ rows, size, className }: { rows: ReactNode[]; size: number; className?: string }) {
  const [wanted, setPage] = useState(1);
  // Rows can leave under us (a refresh), so the page never passes the last one.
  const page = Math.min(wanted, Math.max(1, Math.ceil(rows.length / size)));
  return (
    <>
      <ul className={className}>{rows.slice((page - 1) * size, page * size)}</ul>
      <Pager page={page} size={size} total={rows.length} onPage={setPage} />
    </>
  );
}
