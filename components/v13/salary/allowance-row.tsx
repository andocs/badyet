"use client";

import { useState, useTransition } from "react";
import { deleteAllowance, saveAllowance } from "@/app/(v13)/pay/actions";
import type { YearMonth } from "@/lib/domain/dates";
import { parsePesos } from "@/lib/domain/money";
import type { Allowance } from "@/lib/engine/types";
import { useConfirm, useToast } from "../feedback";
import { Money } from "../money";
import { MonthOfYear, MonthPicker } from "../pickers";
import { SalaryDialog } from "./salary-dialog";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** One recurring allowance: a row you tap to change or remove it. */
export function AllowanceRow({ allowance: a }: { allowance: Allowance }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="v-alw" onClick={() => setOpen(true)} aria-label={`Change ${a.name}`} style={{ width: "100%", textAlign: "left", background: "none", borderLeft: 0, borderRight: 0, borderTop: 0, color: "inherit", font: "inherit", cursor: "pointer" }}>
        <span className="v-grow">
          <b style={{ display: "block" }}>{a.name}</b>
          <span className="v-sm v-muted"><Money value={a.amount} /> · {a.frequency === "monthly" ? "every month" : `once a year, in ${MON[(a.payMonth ?? 1) - 1]}`} · from {label(a.startsOn)}{a.endsOn ? ` to ${label(a.endsOn)}` : ""} · {a.taxable ? "taxed" : "not taxed"} · {a.payslipCutoff === "first" ? "1st" : "2nd"} cutoff</span>
        </span>
        <span aria-hidden="true" className="v-muted" style={{ fontSize: 20 }}>›</span>
      </button>
      {open ? <AllowanceSheet a={a} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function AllowanceSheet({ a, onClose }: { a: Allowance; onClose: () => void }) {
  const [name, setName] = useState(a.name);
  const [amount, setAmount] = useState((a.amount / 100).toFixed(2));
  const [frequency, setFrequency] = useState(a.frequency);
  const [payMonth, setPayMonth] = useState(a.payMonth ?? 6);
  const [startsOn, setStartsOn] = useState<string>(a.startsOn);
  const [endsOn, setEndsOn] = useState<string>(a.endsOn ?? "");
  const [cutoff, setCutoff] = useState(a.payslipCutoff);
  const [taxable, setTaxable] = useState(a.taxable);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const ask = useConfirm();
  const toast = useToast();
  const year = new Date().getFullYear();
  const min = `${year - 10}-01` as YearMonth;
  const max = `${year + 10}-12` as YearMonth;

  const seg = <T extends string>(title: string, value: T, options: [T, string][], onChange: (v: T) => void) => (
    <div className="v-field" style={{ flex: 1 }}>
      <span className="v-flab">{title}</span>
      <div className="v-seg" role="group" aria-label={title} style={{ display: "flex", width: "100%" }}>
        {options.map(([v, text]) => <button key={v} type="button" style={{ flex: 1, whiteSpace: "nowrap" }} aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>)}
      </div>
    </div>
  );
  const row = { display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" } as const;
  const run = (fn: () => Promise<{ error?: string }>, done: string) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.error) setError(r.error);
      else {
        toast(done);
        onClose();
      }
    });
  const save = () => {
    const v = parsePesos(amount);
    if (v === undefined) return setError("Enter an amount in pesos.");
    run(() => saveAllowance(a.id, { name, amount: v, frequency, payMonth: frequency === "yearly" ? payMonth : null, startsOn, endsOn: endsOn || null, cutoff, taxable }), "Allowance saved.");
  };
  const remove = async () => {
    if (await ask({ title: `Remove ${a.name}?`, message: "It leaves your payslips and the timeline.", confirmLabel: "Remove", danger: true })) run(() => deleteAllowance(a.id), "Allowance removed.");
  };

  return (
    <SalaryDialog open title={a.name} sub="Recurring allowance" onClose={onClose}>
      <label className="v-field"><span className="v-flab">Name</span><input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
      <label className="v-field"><span className="v-flab">Amount (₱)</span><input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} /></label>
      {seg("How often", frequency, [["monthly", "Every month"], ["yearly", "Once a year"]], setFrequency)}
      {frequency === "yearly" ? <div className="v-field"><span className="v-flab">In the month of</span><MonthOfYear value={payMonth} label="Month it is paid" onChange={setPayMonth} /></div> : null}
      <div style={row}>
        <div className="v-field" style={{ flex: 1 }}><span className="v-flab">Starts</span><MonthPicker label="Starts" value={startsOn} min={min} max={max} onChange={(v) => v && setStartsOn(v)} /></div>
        <div className="v-field" style={{ flex: 1 }}><span className="v-flab">Ends</span><MonthPicker label="Ends" value={endsOn} min={min} max={max} clearable placeholder="No end" onChange={setEndsOn} /></div>
      </div>
      <div style={row}>
        {seg("Paid in the", cutoff, [["first", "1st cutoff"], ["second", "2nd cutoff"]], setCutoff)}
        {seg("Tax", taxable ? "yes" : "no", [["no", "Not taxed"], ["yes", "Taxable"]], (v) => setTaxable(v === "yes"))}
      </div>
      <p className="v-xs v-muted" style={{ margin: 0 }}>Changing an allowance also changes the payslips already paid since it started.</p>
      {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
      <div className="v-row" style={{ gap: 10 }}>
        <button type="button" className="v-btn v-pri v-grow" disabled={busy} aria-busy={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="v-btn v-redb" disabled={busy} onClick={() => void remove()}>Remove</button>
      </div>
    </SalaryDialog>
  );
}
