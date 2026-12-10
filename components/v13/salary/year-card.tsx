"use client";

import type { IsoDate, YearMonth } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import type { YearTax } from "@/lib/engine/projection";
import type { PayCutoff } from "@/lib/engine/types";
import { isActual } from "@/lib/pay/status";
import { Money } from "../money";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const mark = (actual: boolean): React.CSSProperties => ({ display: "block", height: 10, flex: 1, borderRadius: 5, boxSizing: "border-box", ...(actual ? { background: "var(--accent)" } : { border: "1.5px dashed var(--muted)" }) });

/** The year's tax: what comes back or is still to be taken, withheld against due, and the year's payslips. */
export function YearCard({ tax, today, paydays, onMonth }: { tax: YearTax; today: IsoDate; paydays: { first: number; second: number }; onMonth: (month: YearMonth) => void }) {
  const back = tax.difference > 0;
  const short = tax.difference < 0;
  const top = Math.max(tax.withheld, tax.due, 1);
  const bar = (label: string, value: number, color: string) => (
    <div>
      <div className="v-row v-sp v-sm"><span className="v-muted">{label}</span><b className="v-num"><Money value={money(value)} /></b></div>
      <div style={{ height: 8, borderRadius: 4, background: "var(--soft)", marginTop: 4 }} aria-hidden="true"><i style={{ display: "block", height: 8, borderRadius: 4, width: `${(value / top) * 100}%`, background: color }} /></div>
    </div>
  );
  return (
    <section className="v-card" style={{ padding: 0, overflow: "hidden" }} aria-labelledby="yt">
      <div className="v-hero" style={{ borderRadius: 0, margin: 0, padding: 18 }}>
        <div className="v-row v-sp"><h2 id="yt" className="v-lbl" style={{ margin: 0 }}>Your {tax.year} tax</h2><span className={`v-pill ${short ? "v-warn" : ""}`}>{back ? "Refund" : short ? "Short" : "On track"}</span></div>
        <div className="num" style={{ fontSize: 34, fontWeight: 800, margin: "6px 0 2px" }}><Money value={money(Math.abs(tax.difference))} /></div>
        <div className="v-sm">{back ? "comes back with your 2nd December pay" : short ? "comes off your 2nd December pay" : "nothing to adjust in December"}</div>
      </div>
      <div className="v-stack" style={{ padding: "16px 18px", gap: 12 }}>
        {bar("Withheld", tax.withheld, short ? "var(--gold)" : "var(--accent)")}
        {bar("Due for the year", tax.due, "var(--muted)")}
        <div className="v-row v-sp v-xs v-muted"><span>Taxable pay</span><span className="v-num"><Money value={tax.taxable} /></span></div>
        <div className="v-stack" style={{ borderTop: "1px solid var(--line)", paddingTop: 12, gap: 8 }}>
          <div className="v-row v-sp"><b className="v-sm">Payslips</b><span className="v-xs v-muted">tap a month to open it</span></div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 8 }}>
            {MON.map((name, i) => {
              const month = `${tax.year}-${String(i + 1).padStart(2, "0")}` as YearMonth;
              const state = (["first", "second"] as PayCutoff[]).map((c) => isActual(month, c, today, paydays));
              return (
                <button key={name} type="button" onClick={() => onMonth(month)} aria-label={`${name} payslips: 1st ${state[0] ? "actual" : "planned"}, 2nd ${state[1] ? "actual" : "planned"}`} style={{ background: "none", border: 0, padding: "4px 0", color: "inherit", font: "inherit", cursor: "pointer" }}>
                  <span className="v-xs v-muted" style={{ display: "block", marginBottom: 4 }}>{name}</span>
                  <span style={{ display: "flex", gap: 3 }}><i style={mark(state[0]!)} /><i style={mark(state[1]!)} /></span>
                </button>
              );
            })}
          </div>
          <div className="v-row v-wrap v-xs v-muted" style={{ gap: 12 }}>
            {([["Actual", true], ["Planned", false]] as const).map(([label, actual]) => (
              <span key={label} className="v-row" style={{ gap: 6 }}><span style={{ display: "flex", width: 14 }}><i style={mark(actual)} /></span>{label}</span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
