"use client";

/** "‹ 1–10 of 34 ›" under a list. Draws nothing when everything fits on one page. `page` starts at 1. */
export function Pager({ page, size, total, more = false, busy = false, onPage }: { page: number; size: number; total: number; /** There are more rows than `total` counts. */ more?: boolean; busy?: boolean; onPage: (page: number) => void }) {
  if (total <= size) return null;
  const last = Math.ceil(total / size);
  return (
    <nav className="v-pager" aria-label="Pages">
      <button type="button" aria-label="Previous page" disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>‹</button>
      <span role="status">
        {busy ? <span className="v-spin" aria-label="Loading" /> : `${(page - 1) * size + 1}–${Math.min(total, page * size)} of ${total}${more ? "+" : ""}`}
      </span>
      <button type="button" aria-label="Next page" disabled={busy || page >= last} onClick={() => onPage(page + 1)}>›</button>
    </nav>
  );
}
