"use client";

import { pesoText } from "@/lib/lending/forms";
import { sharesOf, type SplitRow } from "@/lib/lending/split";
import { DatePicker } from "./pickers";

/** Who you split a bill with, what each owes, and when you expect it. `total` is centavos, or null while the amount is not readable. */
export function SplitFields({ total, rows, onRows, dueOn, onDueOn, today }: { total: number | null; rows: SplitRow[]; onRows: (rows: SplitRow[]) => void; dueOn: string; onDueOn: (d: string) => void; today: string }) {
  const split = total !== null && total > 0 ? sharesOf(total, rows.map((r) => ({ ...r, name: r.name || "them" }))) : null;
  const equal = total !== null && total > 0 ? pesoText(Math.floor(total / (rows.length + 1))) : "equal share";
  const set = (i: number, change: Partial<SplitRow>) => onRows(rows.map((r, at) => (at === i ? { ...r, ...change } : r)));
  return (
    <div className="v-stack" style={{ gap: 8 }}>
      {rows.map((r, i) => (
        <div key={i} className="v-row" style={{ gap: 8, alignItems: "flex-end" }}>
          <label className="v-field v-grow"><span className="v-flab">Name</span><input value={r.name} maxLength={80} placeholder="Who owes you" onChange={(e) => set(i, { name: e.target.value })} /></label>
          <label className="v-field v-grow"><span className="v-flab">Owes (₱)</span><input value={r.amount} inputMode="decimal" placeholder={equal} onChange={(e) => set(i, { amount: e.target.value })} /></label>
          {rows.length > 1 ? <button type="button" className="v-btn" aria-label={`Remove ${r.name || "this person"}`} onClick={() => onRows(rows.filter((_, at) => at !== i))}>Remove</button> : null}
        </div>
      ))}
      <div><button type="button" className="v-btn" onClick={() => onRows([...rows, { name: "", amount: "" }])}>Add person</button></div>
      <p className="v-sm" role="status" style={{ margin: 0 }}>{split === null ? "Enter the whole bill above." : "error" in split ? split.error : `Your share: ${pesoText(split.mine)}. Only this counts as spending.`}</p>
      <div className="v-field"><span className="v-flab">Expect it back by</span><DatePicker label="Expect it back by" value={dueOn} min={today} onChange={onDueOn} /></div>
    </div>
  );
}
