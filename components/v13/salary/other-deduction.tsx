"use client";

import { useState, useTransition } from "react";
import { saveOtherDeductionsAction } from "@/app/(v13)/pay/actions";
import { money, parsePesos } from "@/lib/domain/money";
import { MAX_OTHER_DEDUCTIONS, type OtherDeductionDraft } from "@/lib/pay/other-deduction";
import { useConfirm, useToast } from "../feedback";
import { Money } from "../money";
import { Pick } from "../pick";
import { SalaryDialog } from "./salary-dialog";

const blank = (): OtherDeductionDraft => ({ label: "", cutoff: "both", amount: "", amountSecond: "", groupId: "" });

/** What one row takes in the 1st and 2nd cutoff, or null while it is not readable yet. */
function perCutoff(d: OtherDeductionDraft): { first: number; second: number } | null {
  const a = d.amount.trim() === "" ? undefined : parsePesos(d.amount);
  if (a === undefined || a <= 0) return null;
  const b = d.cutoff === "both" && d.amountSecond.trim() !== "" ? parsePesos(d.amountSecond) : a;
  if (b === undefined) return null;
  return { first: d.cutoff === "second" ? 0 : a, second: d.cutoff === "first" ? 0 : b };
}

const CUTOFF_NAME = { first: "1st", second: "2nd", both: "Both" } as const;

/**
 * Payroll deductions that are not the necessary ones, such as your HMO plan or a loan. Each is on the 1st cutoff, the 2nd, or both,
 * with its own amount in each. They lower your take-home, show in their own section on the payslip, and the Budget page lists them
 * without counting them in the planned total. The card is a list; each line is edited in a panel from the right, and "+ Add" opens a new one.
 */
export function OtherDeductionCard({ items, groups }: { items: OtherDeductionDraft[]; /** Your budget categories, to choose which one a deduction shows under. */ groups: { id: string; name: string }[] }) {
  const toast = useToast();
  const ask = useConfirm();
  const [busy, start] = useTransition();
  const [rows, setRows] = useState<OtherDeductionDraft[]>(items);
  // null = closed, -1 = a new line, otherwise the index being edited.
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState<OtherDeductionDraft>(blank());
  const [error, setError] = useState<string | null>(null);

  const edit = (i: number) => {
    setDraft(i < 0 ? blank() : { ...rows[i]! });
    setError(null);
    setOpen(i);
  };
  const close = () => setOpen(null);
  const write = (next: OtherDeductionDraft[], done: string) => {
    setError(null);
    start(async () => {
      const r = await saveOtherDeductionsAction({ items: next });
      if (r.error) setError(r.error);
      else {
        setRows(next);
        setOpen(null);
        toast(done);
      }
    });
  };
  const save = () => {
    if (open === null) return;
    write(open < 0 ? [...rows, draft] : rows.map((x, i) => (i === open ? draft : x)), "Saved.");
  };
  const remove = async () => {
    if (open === null || open < 0) return;
    if (!(await ask({ title: `Remove ${rows[open]!.label || "this deduction"}?`, goes: "This line from your payslips", stays: "Everything else", confirmLabel: "Remove", danger: true }))) return;
    write(rows.filter((_, i) => i !== open), "Removed.");
  };
  const set = (patch: Partial<OtherDeductionDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const pc = perCutoff(draft);

  return (
    <section className="v-card v-stack" aria-labelledby="od-h">
      <div className="v-row v-sp" style={{ alignItems: "flex-start", gap: 12 }}>
        <div>
          <h2 id="od-h">Other payroll deductions</h2>
          <div className="v-xs v-muted">Something your employer takes from a payslip that is not tax, SSS, PhilHealth or Pag-IBIG, such as an HMO plan or a loan. Pick the cutoff it comes off. It lowers your take-home and shows in its own section on the payslip.</div>
        </div>
        <button type="button" className="v-btn v-sm v-pri" style={{ flex: "none", whiteSpace: "nowrap" }} disabled={rows.length >= MAX_OTHER_DEDUCTIONS} onClick={() => edit(-1)}>+ Add</button>
      </div>
      {rows.length === 0 ? <div className="v-xs v-muted">None yet.</div> : null}
      <div className="v-odl">
        {rows.map((d, i) => {
          const p = perCutoff(d);
          const group = groups.find((g) => g.id === d.groupId)?.name ?? "No category";
          return (
            <button key={i} type="button" className="v-odr" onClick={() => edit(i)} aria-label={`Change ${d.label || "this deduction"}`}>
              <span className="v-grow v-nm"><b>{d.label || "Unnamed"}</b><small>{group}</small></span>
              <span className="v-pill">{CUTOFF_NAME[d.cutoff]}</span>
              <b className="v-num v-oda">{p ? <Money value={money(p.first + p.second)} /> : "—"}</b>
              <span className="v-plc" aria-hidden="true">›</span>
            </button>
          );
        })}
      </div>
      <SalaryDialog open={open !== null} onClose={close} title={open !== null && open >= 0 ? draft.label || "Deduction" : "New deduction"} side>
        <label className="v-field"><span className="v-flab">Name</span><input value={draft.label} maxLength={30} placeholder="HMO plan" onChange={(e) => set({ label: e.target.value })} /></label>
        <div className="v-field"><span className="v-flab">Cutoff</span>
          <div className="v-seg v-fit" role="group" aria-label="Cutoff">
            {([["first", "1st"], ["second", "2nd"], ["both", "Both"]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={draft.cutoff === v} onClick={() => set({ cutoff: v })}>{l}</button>)}
          </div>
        </div>
        <div className="v-two v-odtwo">
          <label className="v-field"><span className="v-flab">{draft.cutoff === "both" ? "1st cutoff (₱)" : "Amount (₱)"}</span><input value={draft.amount} inputMode="decimal" placeholder="0" onChange={(e) => set({ amount: e.target.value })} /></label>
          {draft.cutoff === "both" ? (
            <label className="v-field"><span className="v-flab">2nd cutoff (₱)</span><input value={draft.amountSecond} inputMode="decimal" placeholder={draft.amount || "same"} onChange={(e) => set({ amountSecond: e.target.value })} /></label>
          ) : null}
        </div>
        {draft.cutoff === "both" ? <div className="v-xs v-muted">Leave the 2nd empty to use the same amount.</div> : null}
        <div className="v-field"><span className="v-flab">Show under this budget category</span>
          <Pick label="Budget category" value={draft.groupId} placeholder="No category (listed separately)" options={[{ value: "", label: "No category (listed separately)" }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} onChange={(v) => set({ groupId: v })} />
        </div>
        <div className="v-xs v-muted" aria-live="polite">
          {pc ? <><b><Money value={money(pc.first + pc.second)} /> a month</b>{pc.first > 0 && pc.second > 0 ? <>: <Money value={money(pc.first)} /> in the 1st cutoff, <Money value={money(pc.second)} /> in the 2nd.</> : <>, all in the {pc.first > 0 ? "1st" : "2nd"} cutoff.</>}</> : null}
        </div>
        {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
        <div className="v-row" style={{ gap: 10 }}>
          <button type="button" className="v-btn v-pri v-grow" disabled={busy} aria-busy={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
          {open !== null && open >= 0 ? <button type="button" className="v-btn v-redb" disabled={busy} onClick={remove}>Remove</button> : null}
        </div>
      </SalaryDialog>
    </section>
  );
}
