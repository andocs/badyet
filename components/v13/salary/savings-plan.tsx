"use client";

import { useState, useTransition } from "react";
import { saveSavingsPlanAction } from "@/app/(v13)/pay/actions";
import { money, parsePesos } from "@/lib/domain/money";
import { savingsPlanPerCutoff } from "@/lib/engine/payslip";
import { useToast } from "../feedback";
import { V13Icon } from "../icons";
import { Money } from "../money";
import { Pick } from "../pick";

interface Fund { id: string; name: string }

type Mode = "off" | "percent" | "amount";

const MODE_NAME: Record<Mode, string> = { off: "None", percent: "% of basic", amount: "Fixed ₱" };

/**
 * The payroll savings plan: what your employer takes from each payslip into savings. It lowers take-home, and when it names a fund the
 * forecast counts it as saved into that fund (without taking it out of your budget a second time). It shows as a summary with an Edit
 * button at its upper right; Edit turns the card into the form.
 */
export function SavingsPlanCard({ plan, funds, base }: { plan: { bp: number; amount: number | null; fundId: string | null }; funds: Fund[]; base: number }) {
  const toast = useToast();
  const [busy, start] = useTransition();
  const initialMode: Mode = plan.amount != null && plan.amount > 0 ? "amount" : plan.bp > 0 ? "percent" : "off";
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState({ mode: initialMode, percent: plan.bp > 0 ? String(plan.bp / 100) : "", amount: plan.amount != null && plan.amount > 0 ? (plan.amount / 100).toFixed(2) : "", fundId: plan.fundId ?? "" });
  const [mode, setMode] = useState<Mode>(saved.mode);
  const [percent, setPercent] = useState(saved.percent);
  const [amount, setAmount] = useState(saved.amount);
  const [fundId, setFundId] = useState(saved.fundId);
  const [error, setError] = useState<string | null>(null);

  const calc = (m: Mode, p: string, a: string) => {
    const pct = Number(p);
    const pesos = a.trim() === "" ? undefined : parsePesos(a);
    return m === "percent" && Number.isFinite(pct) && pct > 0 ? savingsPlanPerCutoff({ savingsPlanBp: Math.round(pct * 100), savingsPlanAmount: null }, money(base))
      : m === "amount" && pesos !== undefined && pesos > 0 ? money(pesos)
      : null;
  };
  const perCutoff = calc(mode, percent, amount);
  const savedPerCutoff = calc(saved.mode, saved.percent, saved.amount);
  const fundName = (id: string) => funds.find((f) => f.id === id)?.name ?? null;

  const cancel = () => {
    setMode(saved.mode);
    setPercent(saved.percent);
    setAmount(saved.amount);
    setFundId(saved.fundId);
    setError(null);
    setEditing(false);
  };
  const save = () => {
    setError(null);
    const pct = Number(percent);
    const pesos = amount.trim() === "" ? undefined : parsePesos(amount);
    if (mode === "percent" && !(Number.isFinite(pct) && pct > 0 && pct <= 100)) return setError("The percent of your basic pay is more than 0 and up to 100.");
    if (mode === "amount" && !(pesos !== undefined && pesos > 0)) return setError("Enter the amount taken each cutoff, like 2,000.");
    start(async () => {
      const r = await saveSavingsPlanAction({ mode, percentBp: mode === "percent" ? Math.round(pct * 100) : null, amount: mode === "amount" ? pesos : null, fundId: mode === "off" ? null : fundId || null });
      if (r.error) setError(r.error);
      else {
        setSaved({ mode, percent, amount, fundId });
        setEditing(false);
        toast("Savings plan saved.");
      }
    });
  };

  const fundOptions = [{ value: "", label: "No fund (just a payslip deduction)" }, ...funds.map((x) => ({ value: x.id, label: x.name }))];

  return (
    <section className="v-card v-stack" aria-labelledby="sp-h">
      {!editing ? (
        <>
          <div className="v-row v-sp" style={{ alignItems: "flex-start", gap: 12 }}>
            <div>
              <h2 id="sp-h">Payroll savings plan</h2>
              <div className="v-xs v-muted">Money your employer takes from each payslip into savings. It lowers your take-home; the forecast counts it as saved into the fund you pick.</div>
            </div>
            <button type="button" className="v-btn v-sm v-pri" style={{ flex: "none" }} onClick={() => setEditing(true)}><V13Icon name="edit" /> Edit</button>
          </div>
          <div className="v-kv4">
            <div><span className="v-kvl">Plan</span>{saved.mode === "percent" ? `${MODE_NAME.percent} · ${saved.percent}%` : MODE_NAME[saved.mode]}</div>
            <div><span className="v-kvl">Each cutoff</span>{savedPerCutoff !== null ? <Money value={savedPerCutoff} /> : "None"}</div>
            <div><span className="v-kvl">A month</span>{savedPerCutoff !== null ? <Money value={money(savedPerCutoff * 2)} /> : "None"}</div>
            <div><span className="v-kvl">Counts as saved into</span>{saved.mode === "off" ? "None" : fundName(saved.fundId) ?? "No fund"}</div>
          </div>
        </>
      ) : (
        <>
          <div className="v-row v-sp v-wrap" style={{ gap: 10 }}>
            <h2 id="sp-h" style={{ whiteSpace: "nowrap" }}>Payroll savings plan</h2>
            <div className="v-row" style={{ gap: 8 }}>
              <button type="button" className="v-btn v-sm v-pri" disabled={busy} aria-busy={busy} onClick={save}>{busy ? "Saving…" : "Save savings plan"}</button>
              <button type="button" className="v-btn v-sm" disabled={busy} onClick={cancel}>Cancel</button>
            </div>
          </div>
          <div className="v-xs v-muted" style={{ marginTop: -6 }}>Editing. Nothing changes until you save.</div>
          <div className="v-seg" role="group" aria-label="Savings plan">
            {(["off", "percent", "amount"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={mode === v} onClick={() => setMode(v)}>{MODE_NAME[v]}</button>
            ))}
          </div>
          {mode !== "off" ? (
            <div className="v-spedit">
              {mode === "percent" ? <label className="v-field v-spamt"><span className="v-flab">PERCENT OF BASIC</span><input value={percent} inputMode="decimal" placeholder="6" onChange={(e) => setPercent(e.target.value)} aria-label="Percent of basic, each cutoff" /></label> : null}
              {mode === "amount" ? <label className="v-field v-spamt"><span className="v-flab">AMOUNT EACH CUTOFF (₱)</span><input value={amount} inputMode="decimal" placeholder="2,000" onChange={(e) => setAmount(e.target.value)} aria-label="Amount taken each cutoff" /></label> : null}
              <div className="v-field v-spfund"><span className="v-flab">Counts as saved into</span>
                <Pick label="Counts as saved into" value={fundId} options={fundOptions} onChange={setFundId} />
              </div>
            </div>
          ) : null}
          {perCutoff !== null ? (
            <div className="v-note" aria-live="polite">
              <b><Money value={perCutoff} /></b> each cutoff, <b><Money value={money(perCutoff * 2)} /></b> a month
              {fundId ? ` into ${fundName(fundId) ?? "that fund"}` : ", with no fund chosen, so the forecast won't count it as saved"}.
            </div>
          ) : null}
          {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
        </>
      )}
    </section>
  );
}
