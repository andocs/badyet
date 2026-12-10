"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { addSalaryEvent } from "@/app/(v13)/pay/actions";
import { addMonths, type YearMonth } from "@/lib/domain/dates";
import { money, mulBp, parsePesos, sub } from "@/lib/domain/money";
import { monthRange } from "@/lib/engine/months";
import { payForMonth } from "@/lib/engine/projection";
import { compareRows, contributionsOnSlips, firstPaidMonth, taxOnSlips } from "@/lib/salary/preview";
import { buildMonthPay } from "@/lib/engine/payslip";
import type { Allowance, PayCutoff, SalaryEvent } from "@/lib/engine/types";
import type { RaisePayload } from "@/lib/salary/event-input";
import type { PlaceableLine } from "@/lib/salary/load";
import { eventEffect, salaryAt, type SalaryInput } from "@/lib/salary/view";
import { useToast } from "../feedback";
import { Money } from "../money";
import { MonthOfYear, MonthPicker } from "../pickers";
import { Pick } from "../pick";

type Kind = "merit" | "promotion" | "allowance" | "adjustment";
const KINDS: [Kind, string, string][] = [
  ["merit", "Merit raise", "A percent or a new amount on your base"],
  ["promotion", "Promotion", "New base, maybe a new title and grade"],
  ["allowance", "Allowance change", "A new monthly or yearly allowance"],
  ["adjustment", "One-off adjustment", "A single payment, like a back-pay"],
];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (m: YearMonth) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const STEPS = ["What happened", "The numbers", "The extra", "Check the tax", "Save"];

interface Alloc { lineId: string; mode: "amount" | "percent"; value: string }

/**
 * Add a raise, promotion, allowance or one-off in five steps, with the payslip before and after beside the form. The numbers are worked
 * out here by the same engine the rest of the app uses; the server checks them again and saves.
 */
export function RaiseWizard({ input, thisMonth, placeable, initialKind }: { input: SalaryInput; thisMonth: YearMonth; placeable: PlaceableLine[]; initialKind: Kind | null }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<Kind>(initialKind ?? "merit");
  // An allowance you already get can start in the past (up to three years back); everything else starts from next month.
  const [status, setStatus] = useState<"confirmed" | "expected">("confirmed");
  // Something that has happened (or an allowance) may have started up to three years back; an expected change is still ahead.
  const mayBePast = kind === "allowance" || status === "confirmed";
  const months = useMemo(() => (mayBePast ? monthRange(addMonths(thisMonth, -36), 97) : monthRange(addMonths(thisMonth, 1), 60)), [thisMonth, mayBePast]);
  const [month, setMonth] = useState<YearMonth>(addMonths(thisMonth, 1));
  const [mode, setMode] = useState<"pct" | "amt">("pct");
  const [pct, setPct] = useState("3.5");
  const [newBase, setNewBase] = useState("");
  const [title, setTitle] = useState("");
  const [grade, setGrade] = useState("");
  const [alName, setAlName] = useState("");
  const [alAmount, setAlAmount] = useState("");
  const [alFreq, setAlFreq] = useState<"monthly" | "yearly">("monthly");
  const [alMonth, setAlMonth] = useState(6);
  const [alCutoff, setAlCutoff] = useState<PayCutoff>("second");
  const [taxable, setTaxable] = useState(false);
  const [adj, setAdj] = useState("");
  const [allocs, setAllocs] = useState<Alloc[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const toast = useToast();

  // What the form says, as numbers. null means not filled in properly yet.
  const parsed = useMemo(() => {
    const pctNum = Number(pct);
    const base = parsePesos(newBase);
    const alAmt = parsePesos(alAmount);
    const adjAmt = parsePesos(adj);
    return {
      pctBp: Number.isFinite(pctNum) && pctNum > 0 && pctNum <= 1000 ? Math.round(pctNum * 100) : null,
      base: base !== undefined && base > 0 ? base : null,
      alAmt: alAmt !== undefined && alAmt > 0 ? alAmt : null,
      adjAmt: adjAmt !== undefined && adjAmt !== 0 ? adjAmt : null,
    };
  }, [pct, newBase, alAmount, adj]);

  const numbersOk =
    kind === "merit" ? (mode === "pct" ? parsed.pctBp !== null : parsed.base !== null) : kind === "promotion" ? parsed.base !== null : kind === "allowance" ? parsed.alAmt !== null && alName.trim() !== "" : parsed.adjAmt !== null;

  // The input with the new event added, and its effect.
  const after = useMemo<SalaryInput | null>(() => {
    if (!numbersOk) return null;
    const base = { id: "new", effectiveMonth: month, status } as const;
    let event: SalaryEvent;
    let allowances: Allowance[] = [...input.allowances];
    if (kind === "merit") event = { ...base, kind: "merit", pctBp: mode === "pct" ? parsed.pctBp : null, newBase: mode === "amt" ? parsed.base : null };
    else if (kind === "promotion") event = { ...base, kind: "promotion", newBase: parsed.base };
    else if (kind === "allowance") {
      allowances = [...allowances, { id: "new-al", payslipCutoff: alCutoff, name: alName.trim(), amount: parsed.alAmt!, frequency: alFreq, payMonth: alFreq === "yearly" ? alMonth : null, taxable, startsOn: month, endsOn: null }];
      event = { ...base, kind: "allowance", allowanceId: "new-al" };
    } else event = { ...base, kind: "adjustment", oneOffAmount: parsed.adjAmt, oneOffTaxable: taxable };
    return { ...input, events: [...input.events, event], allowances };
  }, [numbersOk, input, month, status, kind, mode, parsed, alCutoff, alName, alFreq, alMonth, taxable]);

  const view = useMemo(() => {
    if (!after) return null;
    const paidIn = firstPaidMonth(month, kind === "allowance" && alFreq === "yearly" ? alMonth : null);
    const pay = (i: SalaryInput) => payForMonth(i, paidIn, { includeExpected: true, withBonuses: false });
    const b = pay(input);
    const a = pay(after);
    return { b, a, paidIn, sb: salaryAt(input, paidIn), sa: salaryAt(after, paidIn), effect: eventEffect(input, after, month) };
  }, [after, input, month, kind, alFreq, alMonth]);

  const monthly = kind !== "adjustment" && !(kind === "allowance" && alFreq === "yearly");
  const change = view ? view.a.takeHome - view.b.takeHome : 0;
  const extra = view && monthly ? money(Math.max(0, change)) : money(0);
  // A change dated before the starting salary is replaced by it.
  const startsOn = input.events.find((e) => e.kind === "start")?.effectiveMonth;
  const beforeStart = (kind === "merit" || kind === "promotion") && !!startsOn && month < startsOn;
  // Budget top-ups only make sense for new money. An allowance that already started is already in your take-home.
  const canPlace = monthly && month > thisMonth;
  const lineOf = (id: string) => placeable.find((l) => l.id === id);
  const placed = allocs.reduce((t, a) => {
    const v = Number(a.value);
    if (!Number.isFinite(v) || v < 0) return t;
    return t + (a.mode === "percent" ? mulBp(extra, Math.round(v * 100)) : Math.round(v * 100));
  }, 0);
  const left = sub(extra, money(placed));
  const overPlaced = left < -50;
  const available = placeable.filter((l) => !allocs.some((a) => a.lineId === l.id));

  function payload(): RaisePayload {
    return {
      kind,
      status,
      month,
      pctBp: kind === "merit" && mode === "pct" ? (parsed.pctBp ?? undefined) : undefined,
      newBase: (kind === "merit" && mode === "amt") || kind === "promotion" ? (parsed.base ?? undefined) : undefined,
      title: kind === "promotion" ? title : undefined,
      grade: kind === "promotion" ? grade : undefined,
      allowance: kind === "allowance" ? { name: alName.trim(), amount: parsed.alAmt ?? 0, frequency: alFreq, payMonth: alFreq === "yearly" ? alMonth : undefined, cutoff: alCutoff, taxable } : undefined,
      adjustment: kind === "adjustment" ? { amount: parsed.adjAmt ?? 0, taxable } : undefined,
      allocations: canPlace
        ? allocs.flatMap((a): RaisePayload["allocations"] => {
            const v = Number(a.value);
            const line = lineOf(a.lineId);
            if (!line || !Number.isFinite(v) || v <= 0) return [];
            return a.mode === "percent" ? [{ lineId: a.lineId, mode: "percent" as const, pctBp: Math.round(v * 100) }] : [{ lineId: a.lineId, mode: "amount" as const, amount: Math.round((v * 100) / line.cutoffs) }];
          })
        : [],
    };
  }

  const save = () => {
    setError(null);
    start(async () => {
      const r = await addSalaryEvent(payload());
      if (r.error) setError(r.error);
      else {
        toast("Salary event saved.");
        router.push("/pay");
      }
    });
  };

  const canNext = step === 1 ? numbersOk : true;
  const skippable = step === 2;

  return (
    <main className="v-main">
      <div className="v-stack v-l">
        <div className="v-row v-sp v-wzhead">
          <div>
            <h1>Raise or promotion</h1>
            <ol className="v-steps" aria-label="Steps">
              {STEPS.map((s, i) => (
                <li key={s} aria-current={i === step ? "step" : undefined} className={i < step ? "v-done" : ""}>
                  <span className="v-st"><b>{i + 1}</b><span className="v-tx">{s}</span></span>
                </li>
              ))}
            </ol>
          </div>
          <Link className="v-btn" href="/pay">Close</Link>
        </div>

        <div className="v-wzgrid">
          <div className="v-card v-wzcard">
            {step === 0 ? (
              <>
                <h2>What changed at work?</h2>
                <p className="v-muted">Pick the closest one. You can add more events later.</p>
                <div className="v-choice" role="radiogroup" aria-label="What happened">
                  {KINDS.map(([v, l, d]) => (
                    <label key={v}><input type="radio" name="k" checked={kind === v} onChange={() => { setKind(v); if (v !== "allowance" && status === "expected" && month <= thisMonth) setMonth(addMonths(thisMonth, 1)); }} />{l}<small>{d}</small></label>
                  ))}
                </div>
                <div style={{ marginTop: 20 }}>
                  <div className="v-lbl" style={{ marginBottom: 6 }}>How sure is it?</div>
                  <div className="v-seg" role="group" aria-label="How sure is it">
                    <button type="button" aria-pressed={status === "confirmed"} onClick={() => setStatus("confirmed")}>It has happened</button>
                    <button type="button" aria-pressed={status === "expected"} onClick={() => { setStatus("expected"); if (kind !== "allowance" && month <= thisMonth) setMonth(addMonths(thisMonth, 1)); }}>I&apos;m expecting it</button>
                  </div>
                  <p className="v-xs v-muted" style={{ margin: "8px 0 0" }}>Expected raises are drawn as hollow markers and feed the forecast, so you can plan ahead. Confirm one when it happens.</p>
                </div>
              </>
            ) : null}

            {step === 1 ? (
              <>
                <h2>The details</h2>
                <p className="v-muted">Watch the payslip on the right change as you type.</p>
                <div className="v-frm">
                  {kind === "merit" ? (
                    <div className="v-seg v-span" role="group" aria-label="How to enter it">
                      <button type="button" aria-pressed={mode === "pct"} onClick={() => setMode("pct")}>A percent</button>
                      <button type="button" aria-pressed={mode === "amt"} onClick={() => setMode("amt")}>A new base</button>
                    </div>
                  ) : null}
                  <div className="v-two">
                    {kind === "merit" && mode === "pct" ? <label className="v-field"><span className="v-flab">Raise %</span><input inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} /></label> : null}
                    {(kind === "merit" && mode === "amt") || kind === "promotion" ? <label className="v-field"><span className="v-flab">New base per month (₱)</span><input inputMode="decimal" value={newBase} onChange={(e) => setNewBase(e.target.value)} placeholder="80,000" /></label> : null}
                    {kind === "allowance" ? <label className="v-field"><span className="v-flab">Name</span><input value={alName} maxLength={60} onChange={(e) => setAlName(e.target.value)} placeholder="Transport allowance" /></label> : null}
                    {kind === "allowance" ? <label className="v-field"><span className="v-flab">Amount (₱)</span><input inputMode="decimal" value={alAmount} onChange={(e) => setAlAmount(e.target.value)} /></label> : null}
                    {kind === "adjustment" ? <label className="v-field"><span className="v-flab">Amount (₱, negative for a deduction)</span><input inputMode="decimal" value={adj} onChange={(e) => setAdj(e.target.value)} placeholder="5,000" /></label> : null}
                    <div className="v-field"><span className="v-flab">{kind === "allowance" ? "Started or starts in" : "Effective month"}</span>
                      <MonthPicker label="Effective month" value={month} min={months[0]!} max={months[months.length - 1]!} onChange={(v) => v && setMonth(v)} />
                    </div>
                  </div>
                  {kind === "allowance" ? <p className="v-xs v-muted" style={{ margin: 0 }}>Already getting this allowance? Pick the month it started, up to three years back. It then shows in your earlier payslips and the timeline too.</p> : null}
                  {kind === "promotion" ? (
                    <div className="v-two">
                      <label className="v-field"><span className="v-flab">New title</span><input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
                      <label className="v-field"><span className="v-flab">Grade</span><input value={grade} maxLength={30} onChange={(e) => setGrade(e.target.value)} /></label>
                    </div>
                  ) : null}
                  {kind === "allowance" ? (
                    <div className="v-two">
                      <div className="v-field"><span className="v-flab">How often</span>
                        <Pick label="How often" value={alFreq} options={[{ value: "monthly", label: "Every month" }, { value: "yearly", label: "Once a year" }]} onChange={(v) => setAlFreq(v as "monthly" | "yearly")} />
                      </div>
                      {alFreq === "yearly" ? (
                        <div className="v-field" style={{ gridColumn: "1 / -1" }}><span className="v-flab">Month it lands</span><MonthOfYear value={alMonth} label="Month it lands" onChange={setAlMonth} /></div>
                      ) : null}
                      <div className="v-field"><span className="v-flab">Lands in the</span>
                        <Pick label="Lands in the" value={alCutoff} options={[{ value: "first", label: "1st cutoff" }, { value: "second", label: "2nd cutoff" }]} onChange={(v) => setAlCutoff(v as PayCutoff)} />
                      </div>
                    </div>
                  ) : null}
                  {kind === "allowance" || kind === "adjustment" ? (
                    <label className="v-row" style={{ gap: 10, minHeight: 44 }}>
                      <button type="button" className="v-sw" role="switch" aria-checked={taxable} aria-label="Payroll taxes it" onClick={() => setTaxable(!taxable)} />
                      <span>Payroll taxes it</span>
                    </label>
                  ) : null}
                </div>
              </>
            ) : null}

            {step === 2 ? (
              <>
                <h2>Where does the extra go?</h2>
                <p className="v-muted">Optional. Put part of the new take-home on budget lines. Whatever you leave unplaced lands in Whatever is left, so it still gets saved.</p>
                {!view || !canPlace || extra <= 0 ? (
                  <div className="v-note"><b>Nothing monthly to place.</b> {monthly && month <= thisMonth ? "This one has already started, so it is already part of your take-home." : "This one does not change your monthly take-home."}</div>
                ) : (
                  <div className="v-stack">
                    <div className="v-row v-sp"><span className="v-muted">New take-home each month</span><b className="v-disp" style={{ fontSize: 24 }}><Money value={extra} /></b></div>
                    <div>
                      {allocs.map((a, i) => {
                        const line = lineOf(a.lineId)!;
                        const v = Number(a.value);
                        return (
                          <div key={a.lineId} className="v-row v-wrap" style={{ gap: 10, padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
                            <span className="v-grow"><b>{line.name}</b><span className="v-xs v-muted" style={{ display: "block" }}>from {label(month)} onward{line.cutoffs === 2 && a.mode === "amount" ? ", split across both cutoffs" : ""}</span></span>
                            <span className="v-seg" role="group" aria-label="Enter as" style={{ padding: 2 }}>
                              <button type="button" aria-pressed={a.mode === "amount"} onClick={() => setAllocs((x) => x.map((r, j) => (j === i ? { ...r, mode: "amount" } : r)))} style={{ padding: "4px 10px", minHeight: 32 }}>₱</button>
                              <button type="button" aria-pressed={a.mode === "percent"} onClick={() => setAllocs((x) => x.map((r, j) => (j === i ? { ...r, mode: "percent" } : r)))} style={{ padding: "4px 10px", minHeight: 32 }}>%</button>
                            </span>
                            <input className="v-lbl-in" value={a.value} inputMode="decimal" style={{ width: 100, textAlign: "right", minHeight: 40 }} aria-label={`${a.mode === "percent" ? "Percent" : "Pesos"} for ${line.name}`} onChange={(e) => setAllocs((x) => x.map((r, j) => (j === i ? { ...r, value: e.target.value } : r)))} />
                            <span className="v-num v-xs v-muted" style={{ minWidth: 84, textAlign: "right" }}>{a.mode === "percent" && Number.isFinite(v) ? <Money value={mulBp(extra, Math.round(v * 100))} /> : ""}</span>
                            <button type="button" className="v-iconbtn v-s" onClick={() => setAllocs((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${line.name}`}>×</button>
                          </div>
                        );
                      })}
                      <div className="v-row v-sp" style={{ padding: "12px 0" }}>
                        <b className={overPlaced ? "v-neg" : ""}>{overPlaced ? "Over by" : "Left to Whatever is left"}</b>
                        <b className={`v-num ${overPlaced ? "v-neg" : "v-pos"}`}><Money value={money(Math.abs(left))} /></b>
                      </div>
                    </div>
                    {available.length > 0 ? (
                      <div className="v-field"><span className="v-sr">Add a budget line</span>
                        <Pick label="Add a budget line" value={null} placeholder="Add a budget line…" options={available.map((x) => ({ value: x.id, label: x.name }))} onChange={(lineId) => setAllocs((x) => [...x, { lineId, mode: "amount", value: String(Math.max(0, Math.round(left / 100))) }])} />
                      </div>
                    ) : null}
                    <p className="v-xs v-muted" style={{ margin: 0 }}>These top-ups stay tied to this raise. If the raise changes or is removed, they change or go with it.</p>
                  </div>
                )}
              </>
            ) : null}

            {step === 3 ? (
              <>
                <h2>Does the tax look right?</h2>
                <p className="v-muted">This is the same working your payslip uses. If your real payslip differs, you can override it in the payslip builder.</p>
                {view ? (
                  <div className="v-frm">
                    {kind === "adjustment" ? (
                      <div className="v-note">A one-off is taxed on top of your regular year at your marginal rate{taxable ? "" : " (you marked it as not taxed)"}. Your payroll may withhold differently.</div>
                    ) : (
                      <div className="v-pre">In {label(view.paidIn)}, income tax is <Money value={taxOnSlips(view.a)} />, {taxOnSlips(view.a) >= taxOnSlips(view.b) ? "up" : "down"} <Money value={money(Math.abs(taxOnSlips(view.a) - taxOnSlips(view.b)))} /> because of this.</div>
                    )}
                    <div className="v-note"><b>Contributions that month:</b> {contributionsOnSlips(view.a).map((x, i) => <span key={x.label}>{i ? ", " : ""}{x.label} <Money value={x.amount} /></span>)}.</div>
                  </div>
                ) : <div className="v-note">Fill in the details first.</div>}
              </>
            ) : null}

            {step === 4 ? (
              <div className="v-stack">
                <h2>Ready to save</h2>
                <p className="v-muted">It will appear on Salary, and the budget, bonuses and forecast will follow.</p>
                <div className="v-card v-flat" style={{ display: "grid", gap: 6 }}>
                  <div className="v-row v-sp"><b>{KINDS.find((k) => k[0] === kind)![1]}{status === "expected" ? " (expected)" : ""}</b><span className="v-pill">{label(month)}</span></div>
                  {view ? <div className="v-sm v-muted" style={{ marginTop: 6 }}><Money value={money(change)} signed /> {monthly ? "a month" : kind === "adjustment" ? "once" : "once a year"}.{kind !== "adjustment" ? <> Over five years <Money value={view.effect.total} signed />.</> : null}</div> : null}
                </div>
                {overPlaced ? <p className="v-flag v-bad" role="alert">The budget top-ups are more than the extra take-home. Go back and lower them.</p> : null}
                {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
                <div className="v-wzfoot">
                  <button type="button" className="v-btn" onClick={() => setStep(3)}>Back</button>
                  <span className="v-gap" />
                  <button type="button" className="v-btn v-pri" disabled={busy || !numbersOk || overPlaced} aria-busy={busy} onClick={save}>{busy ? "Saving…" : "Save event"}</button>
                </div>
              </div>
            ) : null}

            {step < 4 ? (
              <div className="v-wzfoot">
                {step > 0 ? <button type="button" className="v-btn" onClick={() => setStep(step - 1)}>Back</button> : null}
                <span className="v-gap" />
                {skippable ? <button type="button" className="v-btn v-ghost" onClick={() => { setAllocs([]); setStep(3); }}>Skip</button> : null}
                <button type="button" className="v-btn v-pri" disabled={!canNext} onClick={() => setStep(step + 1)}>Next</button>
              </div>
            ) : null}
          </div>

          <aside className="v-wzslip" aria-label="Payslip before and after">
            {beforeStart ? <p className="v-note" style={{ marginTop: 0 }}>This is before your starting salary ({label(startsOn!)}), so it does not change any payslip.</p> : null}
            <div className="v-slip">
              <div className="v-hd">
                <div><div className="v-lbl">Payslip, before and after</div><div className="v-disp" style={{ fontSize: 22 }}>{view ? `${monthly ? "From" : "In"} ${label(view.paidIn)}` : "Fill in the details"}</div></div>
                {view ? (
                  <div style={{ textAlign: "right" }}>
                    {(["first", "second"] as const).map((c) => (
                      <div key={c} className="v-sm"><span className="v-muted">{c === "first" ? "1st" : "2nd"} cutoff </span><b className="v-num"><Money value={money(view.a[c].takeHome - view.b[c].takeHome)} signed /></b></div>
                    ))}
                  </div>
                ) : null}
              </div>
              {view ? <Compare view={view} /> : <div className="v-sec"><p className="v-muted">The payslip appears once the numbers are filled in.</p></div>}
            </div>
            {view && kind !== "adjustment" ? (
              <div className="v-card" style={{ marginTop: 12 }}>
                <div className="v-lbl">Over five years from {label(month)}</div>
                <div className="v-big v-num v-pos" style={{ fontSize: 30 }}><Money value={view.effect.total} signed /></div>
                <div className="v-sm v-muted">{view.effect.total >= 0 ? "more" : "less"} take-home, about{view.effect.bonusPart !== 0 ? <>. Includes <Money value={view.effect.bonusPart} signed /> on bonuses</> : ""}.</div>
              </div>
            ) : null}
          </aside>
        </div>
      </div>
    </main>
  );
}

function Compare({ view }: { view: { b: ReturnType<typeof buildMonthPay>; a: ReturnType<typeof buildMonthPay>; sb: ReturnType<typeof salaryAt>; sa: ReturnType<typeof salaryAt> } }) {
  const rows = compareRows(view.b, view.a, view.sb, view.sa);
  const dif = (a: number, b: number) => {
    const d = b - a;
    return Math.abs(d) < 1 ? <span className="v-dif">same</span> : <span className={`v-dif ${d > 0 ? "v-up" : "v-dn"}`}><Money value={money(d)} signed /></span>;
  };
  return (
    <div className="v-scrollx">
      <table className="v-cmp v-stacktable">
        <thead><tr><th>Per month</th><th>Before</th><th>After</th><th>Change</th></tr></thead>
        <tbody>
          {rows.map(({ label: l, before: b, after: a }) => (
            <tr key={l}><td data-label="Per month">{l}</td><td data-label="Before" className="v-num"><Money value={money(b)} /></td><td data-label="After" className="v-num"><Money value={money(a)} /></td><td data-label="Change" className="v-num">{dif(b, a)}</td></tr>
          ))}
          <tr className="v-tot"><td data-label="Per month">Take-home</td><td data-label="Before" className="v-num"><Money value={view.b.takeHome} /></td><td data-label="After" className="v-num"><Money value={view.a.takeHome} /></td><td data-label="Change" className="v-num">{dif(view.b.takeHome, view.a.takeHome)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

