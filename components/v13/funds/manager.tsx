"use client";

import { useRef, useState, useTransition } from "react";
import { archiveFund, reorderFunds, saveFund } from "@/app/(v13)/funds/actions";
import { money, parsePesos } from "@/lib/domain/money";
import { FUND_COLORS as COLORS } from "@/lib/bonuses/colors";
import type { FedBy } from "@/lib/budget/fund-link";
import { moveTo } from "@/lib/funds/reorder";
import { useConfirm, useToast } from "../feedback";
import { Money } from "../money";
import { MonthOfYear } from "../pickers";
import { Pick } from "../pick";
import { SectionHead } from "../section-head";

export interface FundCard {
  id: string;
  name: string;
  color: string;
  rule: "steps" | "cap" | "reset" | "fixed";
  target: number | null;
  tranches: number[] | null;
  maxPerMonth: number | null;
  fixedAmount: number | null;
  resetMonth: number | null;
  linkedAccountId: string | null;
  shareBp: number | null;
  /** Balance now (from the linked account, or typed in). */
  balance: number;
  /** What the payroll savings plan adds to this fund each month, when it is the fund the plan feeds. */
  planMonthly?: number | null;
  /** This is the fund the payroll savings plan feeds. */
  planLinked?: boolean;
  /** The budget lines that belong to this fund. */
  fedBy?: FedBy[];
  topUp?: boolean;
}

const RULES: ["steps" | "cap" | "reset" | "fixed", string, string][] = [
  ["steps", "Fill in steps", "One tranche at a time (like an emergency fund)"],
  ["cap", "Fill to cap", "Keep going until the cap is full, or with no cap at all"],
  ["reset", "Reset each year", "Starts again every January (like travel)"],
  ["fixed", "Fixed monthly", "Same amount every month, with a cap if you want one"],
];
const EFFECT: Record<string, string> = {
  steps: "In steps: takes up to your monthly limit until the current tranche is full, then moves on to the next tranche.",
  cap: "To cap: takes what the pool allows, in priority order, until it hits the cap, then drops out. With no cap it keeps taking what the funds above it leave; use Most per month to hold it back.",
  reset: "Resets every January: the balance returns to zero and filling starts over.",
  fixed: "Fixed: the same amount each month if the pool can cover it, until the cap if you set one. With no cap it keeps going, and takes no extra from bonuses.",
};
const peso = (n: number | null) => (n === null ? "" : (n / 100).toFixed(2));

interface Draft {
  id?: string;
  name: string;
  color: string;
  linked: boolean;
  accountId: string;
  shareBp: string;
  startBalance: string;
  /** The payroll savings plan goes into this fund. Only one fund can have it. */
  linkPlan: boolean;
  topUp: boolean;
  rule: FundCard["rule"];
  target: string;
  max: string;
  tranches: string;
  fixed: string;
  resetMonth: number;
}

const draftOf = (f?: FundCard): Draft => ({
  id: f?.id,
  name: f?.name ?? "",
  color: f?.color ?? COLORS[0]!,
  linked: !!f?.linkedAccountId,
  accountId: f?.linkedAccountId ?? "",
  shareBp: f?.shareBp ? String(f.shareBp / 100) : "",
  startBalance: f ? peso(f.balance) : "",
  linkPlan: !!f?.planLinked,
  topUp: !!f?.topUp,
  rule: f?.rule ?? "cap",
  target: peso(f?.target ?? null),
  max: peso(f?.maxPerMonth ?? null),
  tranches: (f?.tranches ?? []).map((t) => (t / 100).toFixed(2)).join(", "),
  fixed: peso(f?.fixedAmount ?? null),
  resetMonth: f?.resetMonth ?? 1,
});

/** The funds in default priority order, and an editor for the selected one. */
export function FundsManager({ funds, accounts }: { funds: FundCard[]; accounts: { id: string; name: string }[] }) {
  const [order, setOrder] = useState(funds.map((f) => f.id));
  const [sel, setSel] = useState<string | "new">(funds[0]?.id ?? "new");
  const [d, setD] = useState<Draft>(() => draftOf(funds[0]));
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const ask = useConfirm();
  const toast = useToast();
  const [archiving, setArchiving] = useState(false);
  const [ordering, startOrder] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const rowsBox = useRef<HTMLDivElement>(null);
  const savedOrder = useRef(order);
  const byId = new Map(funds.map((f) => [f.id, f]));
  // A fund added since the page opened goes last, an archived one drops out.
  const ids = [...order.filter((id) => byId.has(id)), ...funds.filter((f) => !order.includes(f.id)).map((f) => f.id)];
  const list = ids.map((id) => byId.get(id)!);
  const set = (c: Partial<Draft>) => setD((x) => ({ ...x, ...c }));

  const pick = (id: string | "new") => {
    setSel(id);
    setD(draftOf(id === "new" ? undefined : byId.get(id)));
    setError(null);
    setNote(null);
  };
  const saveOrder = (next: string[], from: string[]) => {
    if (next.join() === from.join()) return;
    startOrder(async () => {
      const r = await reorderFunds(next).catch(() => ({ error: "Could not save the order. Try again." }));
      if (r.error) {
        setOrder(savedOrder.current);
        toast(r.error, "bad");
      } else {
        savedOrder.current = next;
        toast("Order saved.");
      }
    });
  };
  /** Drag a row by its handle, with a mouse or a finger. The list reorders under the pointer and saves on drop. */
  const grab = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0 || dragging) return;
    e.preventDefault();
    setDragging(id);
    const from = ids;
    let next = ids;
    const stop = new AbortController();
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      for (const row of rowsBox.current?.querySelectorAll<HTMLElement>("[data-sort]") ?? []) {
        const over = row.dataset.sort!;
        const box = row.getBoundingClientRect();
        if (over === id || ev.clientY < box.top || ev.clientY > box.bottom) continue;
        next = moveTo(next, id, next.filter((x) => x !== id).indexOf(over) + (ev.clientY < box.top + box.height / 2 ? 0 : 1));
        setOrder(next);
      }
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      stop.abort();
      setDragging(null);
      if (ev.type === "pointercancel") setOrder(from);
      else saveOrder(next, from);
    };
    window.addEventListener("pointermove", move, { signal: stop.signal });
    window.addEventListener("pointerup", end, { signal: stop.signal });
    window.addEventListener("pointercancel", end, { signal: stop.signal });
  };
  const arrow = (e: React.KeyboardEvent, id: string) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const next = moveTo(ids, id, ids.indexOf(id) + (e.key === "ArrowUp" ? -1 : 1));
    setOrder(next);
    saveOrder(next, ids);
  };

  const fed = (d.id ? byId.get(d.id)?.fedBy : undefined) ?? [];

  const save = () => {
    setError(null);
    setNote(null);
    const money1 = (s: string) => (s.trim() === "" ? null : parsePesos(s));
    const target = money1(d.target), max = money1(d.max), fixed = money1(d.fixed), startBalance = money1(d.startBalance);
    if ([target, max, fixed, startBalance].some((x) => x === undefined)) return setError("Check the amounts: pesos like 1,250.50.");
    const tranches = d.rule === "steps" ? d.tranches.split(",").map((t) => parsePesos(t.trim())).filter((t): t is NonNullable<typeof t> => t !== undefined && t > 0) : null;
    setArchiving(false);
    start(async () => {
      const r = await saveFund({
        id: d.id, name: d.name, color: d.color, rule: d.rule, target, tranches, maxPerMonth: max, fixedAmount: d.rule === "fixed" ? fixed : null,
        resetMonth: d.rule === "reset" ? d.resetMonth : null, topUp: fed.length > 0 ? d.topUp : undefined, linkPlan: d.linkPlan, linkedAccountId: d.linked ? d.accountId || null : null,
        shareBp: d.linked && d.shareBp.trim() !== "" ? Math.round(Number(d.shareBp) * 100) : null, startBalance: d.linked ? null : startBalance,
      });
      if (r.error) setError(r.error);
      else {
        setNote("Saved.");
        toast("Fund saved.");
      }
    });
  };
  const archive = async () => {
    if (!d.id) return;
    if (!(await ask({ title: `Archive “${byId.get(d.id)?.name ?? d.name}”?`, goes: "The fund, from the forecast", stays: "Its linked account and your spending", confirmLabel: "Archive", danger: true }))) return;
    setArchiving(true);
    start(async () => {
      const r = await archiveFund(d.id!);
      if (r.error) setError(r.error);
      else {
        pick("new");
        toast("Fund archived.");
      }
    });
  };

  const cap = (f: FundCard) => f.target ?? f.tranches?.[f.tranches.length - 1] ?? 0;
  return (
    <>
    <SectionHead title="Savings" tab="/funds" description="Where the savings pool goes each month, first come first served." action={<button type="button" className="v-btn v-pri" onClick={() => { pick("new"); requestAnimationFrame(() => document.getElementById("edh")?.scrollIntoView({ block: "nearest", behavior: "smooth" })); }}>+ New fund</button>} />
    <div className="v-cols5">
      <section aria-labelledby="po">
        <div className="v-row v-sp" style={{ marginBottom: 8 }}><h2 id="po">Default priority</h2><span className="v-xs v-muted" role="status">{ordering ? "Saving order…" : "Top gets filled first"}</span></div>
        <div ref={rowsBox} aria-busy={ordering}>
        {list.map((f, i) => {
          const p = cap(f) > 0 ? Math.min(100, (f.balance / cap(f)) * 100) : 0;
          return (
            <div key={f.id} data-sort={f.id} className={`v-fundrow ${dragging === f.id ? "v-dragging" : ""}`}>
              <button type="button" className="v-fundgrip" aria-label={`Reorder ${f.name}, priority ${i + 1} of ${list.length}. Drag, or use the up and down arrow keys.`} onPointerDown={(e) => grab(e, f.id)} onKeyDown={(e) => arrow(e, f.id)}>
                <svg viewBox="0 0 16 22" aria-hidden="true">{[5, 11, 17].map((y) => <g key={y}><circle cx="5" cy={y} r="1.8" /><circle cx="11" cy={y} r="1.8" /></g>)}</svg>
              </button>
              <button type="button" className="v-fund v-grow" aria-pressed={sel === f.id} onClick={() => pick(f.id)}>
                <span className="v-n">{i + 1}</span>
                <i className="v-dot" style={{ background: f.color, width: 14, height: 14 }} />
                <span className="v-grow"><b>{f.name}</b><span className="v-xs v-muted" style={{ display: "block" }}>{f.fedBy?.length && !f.topUp ? "Fed by its budget lines" : RULES.find((r) => r[0] === f.rule)![1]}</span>{f.planMonthly ? <span className="v-xs v-ok" style={{ display: "block" }}>+ <Money value={money(f.planMonthly)} /> a month from your payroll savings plan</span> : null}
                  <div className="v-bar" role="img" aria-label={`${f.name} ${Math.round(p)} percent of target`}><i style={{ width: `${p}%`, background: f.color }} /></div></span>
                <span style={{ textAlign: "right" }}><b className="v-num"><Money value={money(f.balance)} /></b>{cap(f) > 0 ? <span className="v-xs v-muted v-num" style={{ display: "block" }}>of <Money value={money(cap(f))} /></span> : null}</span>
              </button>
            </div>
          );
        })}
        </div>
        {list.length === 0 ? <p className="v-muted">No funds yet. Add one to start filling it from your savings pool.</p> : null}
        <div className="v-note" style={{ marginTop: 12 }}>Any month can use a different order, a pinned amount or a skip. Those live on the Forecast, never here.</div>
      </section>

      <section className="v-card" aria-labelledby="edh">
        <div className="v-row v-sp"><h2 id="edh">{d.id ? d.name || "Fund" : "New fund"}</h2>{d.id ? <span className="v-pill">Priority {ids.indexOf(d.id) + 1} of {ids.length}</span> : null}</div>
        <div className="v-stack" style={{ marginTop: 14 }}>
          <div className="v-grid2">
            <label className="v-field"><span className="v-flab">Name</span><input value={d.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} /></label>
            <div className="v-field"><span className="v-flab">Colour</span>
              <div className="v-row v-wrap" style={{ gap: 8, paddingTop: 8 }} role="group" aria-label="Colour">
                {COLORS.map((c) => <button key={c} type="button" className="v-sw-c" style={{ background: c }} aria-label={`Colour ${c}`} aria-pressed={d.color === c} onClick={() => set({ color: c })} />)}
              </div>
            </div>
          </div>
          <div className="v-field"><span className="v-flab">Starting balance</span>
            <div className="v-seg" role="group" aria-label="Starting balance" style={{ width: "100%" }}>
              <button type="button" style={{ flex: 1 }} aria-pressed={d.linked} onClick={() => set({ linked: true })}>Linked to an account</button>
              <button type="button" style={{ flex: 1 }} aria-pressed={!d.linked} onClick={() => set({ linked: false })}>Typed in</button>
            </div>
          </div>
          {d.linked ? (
            <div className="v-grid2">
              <div className="v-field"><span className="v-flab">Account</span>
                <Pick label="Account" value={d.accountId || null} options={accounts.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => set({ accountId: v })} placeholder="Pick an account" />
              </div>
              <label className="v-field"><span className="v-flab">Share of it (%)</span>
                <input value={d.shareBp} inputMode="decimal" onChange={(e) => set({ shareBp: e.target.value })} placeholder="100" />
                <span className="v-xs v-muted">Empty if this fund is the whole account</span>
              </label>
            </div>
          ) : (
            <label className="v-field"><span className="v-flab">Balance today (₱)</span><input value={d.startBalance} inputMode="decimal" onChange={(e) => set({ startBalance: e.target.value })} /></label>
          )}
          <div className="v-row v-sp" style={{ gap: 12 }}>
            <div>
              <b>Payroll savings plan goes into this fund</b>
              <div className="v-xs v-muted">
                Only one fund can have it{(() => { const other = list.find((x) => x.planLinked && x.id !== d.id); return other && d.linkPlan ? `. Turning it on here moves it from ${other.name}` : ""; })()}. It always lands in full, this fund never resets, and it gets none of your general savings.
              </div>
            </div>
            <button type="button" className="v-sw" role="switch" aria-checked={d.linkPlan} aria-label="Payroll savings plan goes into this fund" onClick={() => set({ linkPlan: !d.linkPlan })} />
          </div>
          {fed.length > 0 ? (
            <div className="v-stack" style={{ gap: 10 }}>
              <div className="v-note">
                <b>Fed by your budget:</b>
                {fed.map((x, i) => <span key={i} style={{ display: "block" }}>{x.line} in {x.budget}: {x.amount}</span>)}
                <span className="v-xs v-muted" style={{ display: "block" }}>Change the amounts on Budget. A budget without a line for this fund adds nothing from it.</span>
              </div>
              <div className="v-row v-sp" style={{ gap: 12 }}>
                <div>
                  <b>Also top up from shared savings</b>
                  <div className="v-xs v-muted">{d.topUp ? "It gets its budget lines, then takes shared and bonus savings by the fill rule below in every month." : "Off: it gets its budget lines, plus bonus savings in the months the budget in use has a line for it. No shared savings. The cap below still applies."}</div>
                </div>
                <button type="button" className="v-sw" role="switch" aria-checked={d.topUp} aria-label="Also top up from shared savings" onClick={() => set({ topUp: !d.topUp })} />
              </div>
            </div>
          ) : null}
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="v-lbl">Fill rule</legend>
            <div className="v-rulegrid">
              {RULES.map(([v, n, s]) => <label key={v}><input type="radio" name="r" checked={d.rule === v} onChange={() => set({ rule: v })} />{n}<small>{s}</small></label>)}
            </div>
          </fieldset>
          <div className="v-grid2">
            <label className="v-field"><span className="v-flab">{d.rule === "steps" ? "Hard cap (optional, ₱)" : d.rule === "cap" ? "Cap (₱, empty = no cap)" : d.rule === "fixed" ? "Cap (optional, ₱)" : "Target or cap (₱)"}</span><input value={d.target} inputMode="decimal" placeholder={d.rule === "fixed" || d.rule === "cap" ? "no cap" : undefined} onChange={(e) => set({ target: e.target.value })} /></label>
            <label className="v-field"><span className="v-flab">Most per month (optional, ₱)</span><input value={d.max} inputMode="decimal" placeholder="no limit" onChange={(e) => set({ max: e.target.value })} /></label>
          </div>
          {d.rule === "steps" ? <label className="v-field"><span className="v-flab">Tranches (₱, comma separated)</span><input value={d.tranches} onChange={(e) => set({ tranches: e.target.value })} placeholder="100,000.00" /><span className="v-xs" style={{ fontWeight: 500 }}>Fills the first one, then the next; the last repeats.</span></label> : null}
          {d.rule === "fixed" ? <label className="v-field"><span className="v-flab">Fixed amount per month (₱)</span><input value={d.fixed} inputMode="decimal" onChange={(e) => set({ fixed: e.target.value })} /></label> : null}
          {d.rule === "reset" ? <div className="v-field"><span className="v-flab">Starts again in</span><MonthOfYear value={d.resetMonth} label="Month it starts again" onChange={(m) => set({ resetMonth: m })} /></div> : null}
          <div className="v-note"><b>{EFFECT[d.rule]!.split(":")[0]}:</b>{EFFECT[d.rule]!.slice(EFFECT[d.rule]!.indexOf(":") + 1)}</div>
          {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
          {note ? <p className="v-flag" role="status" style={{ background: "var(--tint)", color: "var(--accent-text)" }}>{note}</p> : null}
          <div className="v-row"><button type="button" className="v-btn v-pri" disabled={busy} aria-busy={busy && !archiving} onClick={save}>{busy && !archiving ? "Saving…" : "Save fund"}</button>{d.id ? <button type="button" className="v-btn" disabled={busy} aria-busy={busy && archiving} onClick={archive}>Archive</button> : null}</div>
        </div>
      </section>
    </div>
    </>
  );
}
