"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import { deleteRule, savePaydays, setNotifCapture } from "@/app/(v13)/settings/actions";
import { EXPORTS, type ExportName } from "@/lib/export/csv";
import type { FormState } from "@/lib/form-state";
import { useConfirm, useToast } from "./feedback";
import { DayOfMonth } from "./pickers";
import { SheetHead } from "./sheet";

/** Runs a server action and reports the result as a toast, so every save looks the same. */
export function useAct() {
  const toast = useToast();
  const [busy, start] = useTransition();
  const act = (fn: () => Promise<FormState>, ok: string) => start(async () => { const r = await fn(); toast(r.error ?? ok, r.error ? "bad" : "ok"); });
  return { busy, act };
}

const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** Paydays. The office-day amount is worked out from the RTO lines on Budget, so it is not set here. */
export function PaydaysCard({ first, second, nextNote }: { first: number; second: number; /** When the next pay lands, and why if it moved. */ nextNote?: string }) {
  const [a, setA] = useState(first);
  const [b, setB] = useState(second);
  const p = useAct();
  return (
    <section className="v-card v-stack" aria-labelledby="pd">
      <h2 id="pd">Paydays</h2>
      <div className="v-grid2">
        <div className="v-field"><span className="v-flab">First payday</span><DayOfMonth label="First payday" value={a} min={1} max={27} onChange={setA} /></div>
        <div className="v-field"><span className="v-flab">Second payday</span><DayOfMonth label="Second payday" value={b} min={2} max={28} onChange={setB} /></div>
      </div>
      <p className="v-xs v-muted" style={{ margin: 0 }}>Cutoffs run payday to payday: paid the {ord(a)} covers the {ord(a + 1)}–{ord(b - 1)}; paid the {ord(b)} covers the {ord(b)}–{ord(a)} of next month. A payday on a weekend or holiday is paid the working day before, and the cutoff moves with it.</p>
      {nextNote ? <div className="v-note">{nextNote}</div> : null}
      <div className="v-row v-wrap"><button type="button" className="v-btn v-sm v-pri" disabled={p.busy} aria-busy={p.busy} onClick={() => p.act(() => savePaydays({ first: a, second: b }), "Paydays saved.")}>Save paydays</button></div>
    </section>
  );
}

/** One button that opens a sheet with a switch per table, then downloads a CSV for each one left on. */
export function ExportData() {
  const dialog = useRef<HTMLDialogElement>(null);
  const toast = useToast();
  const [off, setOff] = useState<ReadonlySet<ExportName>>(new Set());
  const [busy, setBusy] = useState(false);
  const picked = EXPORTS.filter((n) => !off.has(n));
  const toggle = (n: ExportName) =>
    setOff((cur) => {
      const next = new Set(cur);
      if (!next.delete(n)) next.add(n);
      return next;
    });
  const download = async () => {
    setBusy(true);
    for (const n of picked) {
      const a = document.createElement("a");
      a.href = `/export/${n}`;
      a.download = "";
      a.click();
      // Browsers drop downloads that start all at once.
      await new Promise((done) => setTimeout(done, 300));
    }
    setBusy(false);
    dialog.current?.close();
    toast(`Downloading ${picked.length} ${picked.length === 1 ? "file" : "files"}.`);
  };
  return (
    <>
      <div className="v-row">
        <button type="button" className="v-btn v-pri" onClick={() => { setOff(new Set()); dialog.current?.showModal(); }}>Export your data</button>
      </div>
      <dialog ref={dialog} className="v-fdlg" aria-label="Export your data" onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <div className="v-qa">
          <div className="v-grab" aria-hidden="true" />
          <SheetHead icon="↓" title="Export your data" sub="One CSV for each table" onClose={() => dialog.current?.close()} />
          <div style={{ maxHeight: "46vh", overflow: "auto", flex: "none" }}>
            {EXPORTS.map((n) => {
              const name = n.charAt(0).toUpperCase() + n.slice(1).replace(/_/g, " ");
              return (
                <div key={n} className="v-row v-sp" style={{ padding: "8px 0" }}>
                  <b>{name}</b>
                  <button type="button" className="v-sw" role="switch" aria-checked={!off.has(n)} aria-label={name} disabled={busy} onClick={() => toggle(n)} />
                </div>
              );
            })}
          </div>
          <button type="button" className="v-btn v-pri" disabled={busy || picked.length === 0} aria-busy={busy} onClick={download}>{busy ? "Downloading…" : "Download selected"}</button>
        </div>
      </dialog>
    </>
  );
}

/** Phone notification capture and the merchant rules you have made. */
export function NotificationsCard({ enabled, rules: rulesIn }: { enabled: boolean; rules: { id: string; pattern: string; category: string }[] }) {
  const [on, setOn] = useState(enabled);
  const n = useAct();
  const ask = useConfirm();
  const toast = useToast();
  // A deleted rule leaves the list at once; the server catches up behind it.
  const [rules, drop] = useOptimistic(rulesIn, (cur, id: string) => cur.filter((x) => x.id !== id));
  const [, startRule] = useTransition();
  const removeRule = (id: string) =>
    startRule(async () => {
      drop(id);
      const res = await deleteRule(id);
      if (res.error) toast(res.error, "bad");
      else toast("Rule deleted.");
    });
  return (
    <section className="v-card v-stack" aria-labelledby="nt">
      <h2 id="nt">Phone notifications</h2>
      <div className="v-row v-sp">
        <div><b>Read bank and wallet notifications</b><div className="v-xs v-muted">GCash, Maya, BPI. Only amount, merchant and time leave the phone. The phone app does the reading: this switch turns it on or off.</div></div>
        <button type="button" className="v-sw" role="switch" aria-checked={on} aria-label="Read notifications" disabled={n.busy} onClick={() => { const next = !on; setOn(next); n.act(() => setNotifCapture(next), "Saved."); }} />
      </div>
      <div>
        <b>Rules</b>
        <div className="v-xs v-muted" style={{ marginBottom: 6 }}>Made from the Inbox with &quot;Always put this here&quot;.</div>
        {rules.length === 0 ? <p className="v-muted v-sm" style={{ margin: 0 }}>No rules yet.</p> : rules.map((x) => (
          <div key={x.id} className="v-row v-sp" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
            <span><b>{x.pattern}</b> → {x.category}</span>
            <button type="button" className="v-btn v-sm v-ghost" onClick={async () => { if (await ask({ title: `Delete the rule for ${x.pattern}?`, goes: "Automatic sorting of its transactions", stays: "Transactions already sorted", confirmLabel: "Delete", danger: true })) removeRule(x.id); }}>Delete</button>
          </div>
        ))}
      </div>
    </section>
  );
}
