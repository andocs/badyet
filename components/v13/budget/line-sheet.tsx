"use client";

import { useState } from "react";
import { formatPesos, money, parsePesos } from "@/lib/domain/money";
import { FUND_NEW, FUND_NONE, choiceFrom, type FundChoice } from "@/lib/budget/fund-link";
import { SHEET, goalMonths, lineSummary, monthlyOf, type SheetKind } from "@/lib/budget/line-sheet";
import type { LineInput } from "@/lib/budget/line-input";
import type { LineView } from "@/lib/budget/view";
import type { FundOption } from "@/lib/funds/cards";
import { FUND_COLORS } from "@/lib/bonuses/colors";
import { stableColor } from "@/lib/accounts/order";
import { MonthPicker } from "../pickers";
import { Pick } from "../pick";
import { CardStack } from "../kit/card-stack";
import { SlideSwitch } from "../kit/slide-switch";
import { Band, SheetHead } from "../sheet";

interface Option { id: string; name: string }
const ACCOUNT_FALLBACK = ["#2F5BD7", "#087A5A", "#B03030", "#7A3FB8", "#0F7A95", "#B83A86"];

export interface Draft {
  id?: string;
  name: string;
  categoryId: string;
  rule: "fixed" | "pct" | "rest";
  value: string;
  /** The 2nd cutoff's amount (fixed line on both cutoffs); empty = the same as the first. */
  valueSecond: string;
  /** Reimbursement: how much comes back each month, which cutoff it lands in, and the day. */
  rbOn: boolean;
  rbAmount: string;
  rbCutoff: "first" | "second";
  rbDay: string;
  cutoff: "first" | "second" | "both";
  accountId: string;
  /** The savings fund: "" = not chosen yet, "none", "new" or a fund id. */
  fund: string;
  /** A new fund's name (empty = the line's name) and goal. */
  fundName: string;
  fundCap: string;
  startsOn: string;
  endsOn: string;
  isDraft: boolean;
  daily: boolean;
  tick: "none" | "rto" | "rto_contingency";
}

export const blankDraft = (kind: SheetKind, categoryId: string): Draft => ({ name: "", categoryId, rule: "fixed", value: "", valueSecond: "", rbOn: false, rbAmount: "", rbCutoff: "first", rbDay: "", cutoff: "both", accountId: "", fund: "", fundName: "", fundCap: "", startsOn: "", endsOn: "", isDraft: false, daily: kind === "wants", tick: "none" });

export const draftOf = (l: LineView, funds: readonly { id: string }[]): Draft => ({
  id: l.id,
  name: l.name,
  categoryId: l.categoryId,
  rule: l.rule,
  value: l.rule === "pct" ? String((l.pctBp ?? 0) / 100) : l.rule === "fixed" && l.fixed !== null ? (l.fixed / 100).toFixed(2) : "",
  valueSecond: l.fixedSecond !== null ? (l.fixedSecond / 100).toFixed(2) : "",
  rbOn: !!l.reimburse,
  rbAmount: l.reimburse ? (l.reimburse.amount / 100).toFixed(2) : "",
  rbCutoff: l.reimburse?.cutoff ?? "first",
  rbDay: l.reimburse?.day ? String(l.reimburse.day) : "",
  cutoff: l.cutoff,
  accountId: l.accountId ?? "",
  // A line whose fund was removed reads as having none.
  fund: funds.some((f) => f.id === l.fundId) ? l.fundId! : FUND_NONE,
  fundName: "",
  fundCap: "",
  startsOn: l.startsOn ?? "",
  endsOn: l.endsOn ?? "",
  isDraft: l.isDraft,
  daily: l.countsToDaily,
  tick: l.kind === "rto" ? "rto" : l.kind === "rto_contingency" ? "rto_contingency" : "none",
});

/** The editor's fields as the line to save, or what is wrong with them. */
export function toLine(d: Draft, kind: SheetKind): (LineInput & { fund: FundChoice }) | { error: string } {
  const pct = Number(d.value);
  const amount = parsePesos(d.value);
  if (d.rule === "fixed" && amount === undefined) return { error: d.cutoff === "both" ? "Enter the 1st cutoff's amount, like 1,250.50." : "Enter the amount, like 1,250.50." };
  if (d.rule === "pct" && (!Number.isFinite(pct) || pct < 0 || pct > 100)) return { error: "A percent line takes 0 to 100%." };
  const second = d.valueSecond.trim() === "" ? null : parsePesos(d.valueSecond);
  if (second === undefined) return { error: "Enter the 2nd cutoff's amount, like 10,000, or leave it empty to use the same amount." };
  const rb = !d.rbOn || d.rbAmount.trim() === "" ? null : parsePesos(d.rbAmount);
  if (rb === undefined) return { error: "Enter how much is paid back each month, like 2,099." };
  if (d.rbOn && !rb) return { error: "Enter how much is paid back each month, or turn Paid back to you off." };
  const rbDay = d.rbDay.trim() === "" ? null : Number(d.rbDay);
  if (rb !== null && rbDay !== null && (!Number.isInteger(rbDay) || rbDay < 1 || rbDay > 31)) return { error: "The deposit day is 1 to 31." };
  // A savings line says which fund it goes into; any other line has none.
  let fund: FundChoice = { id: null };
  if (kind === "savings" && d.rule !== "rest") {
    const cap = d.fundCap.trim() === "" ? null : parsePesos(d.fundCap);
    if (d.fund === FUND_NEW && cap === undefined) return { error: "Enter the new fund's goal, like 24,000, or leave it empty." };
    const picked = choiceFrom(d.fund, d.fundName || d.name, cap ?? null);
    if ("error" in picked) return picked;
    fund = picked;
  }
  return {
    id: d.id,
    name: d.name,
    categoryId: d.categoryId,
    rule: d.rule,
    amount: d.rule === "fixed" ? (amount ?? null) : null,
    amountSecond: d.rule === "fixed" && d.cutoff === "both" ? second : null,
    reimburse: rb !== null && rb > 0 ? { amount: money(rb), cutoff: d.rbCutoff, day: rbDay } : null,
    pctBp: d.rule === "pct" ? Math.round(pct * 100) : null,
    cutoff: d.cutoff,
    accountId: d.accountId || null,
    startsOn: d.startsOn || null,
    endsOn: d.endsOn || null,
    isDraft: d.isDraft,
    countsToDaily: d.daily,
    kind: d.rule === "rest" || d.tick === "none" ? "normal" : d.tick,
    fund,
  } as LineInput & { fund: FundChoice };
}

const peso = (n: number) => formatPesos(money(n));

/** The sheet for one line. Each main group has its own: it shows that group's categories and only the settings that apply to it. */
export function LineSheet({ draft: d, kind, color, categories, accounts, funds, takeHome, error, busy, removing = false, set, onClose, onSave, onDelete }: {
  draft: Draft; kind: SheetKind; color: string;
  /** This group's categories only. */
  categories: Option[]; accounts: (Option & { kind?: string; color?: string | null })[]; funds: FundOption[]; takeHome: number; error: string | null; busy: boolean; removing?: boolean;
  set: (c: Partial<Draft>) => void; onClose: () => void; onSave: () => void; onDelete: () => void;
}) {
  const words = SHEET[kind];
  const thisYear = new Date().getFullYear();
  const savings = kind === "savings";
  // A setting that is already on stays in reach, so nothing hidden is ever quietly in force.
  const [had] = useState(() => ({ daily: d.daily, rb: d.rbOn, tick: d.tick !== "none", rest: d.rule === "rest" }));
  const [openMore] = useState(() => !!(d.startsOn || d.endsOn || d.isDraft || (kind !== "essentials" && d.accountId) || (savings && d.rule !== "fixed") || (kind !== "wants" && d.daily) || (kind !== "essentials" && (d.rbOn || d.tick !== "none"))));
  const rules = ([["fixed", "Fixed"], ["pct", "% of take-home"], ["rest", "What is left"]] as const).filter(([v]) => v !== "rest" || kind !== "essentials" || had.rest);

  const second = d.valueSecond.trim() === "" ? null : parsePesos(d.valueSecond);
  const sum = { rule: d.rule, cutoff: d.cutoff, first: parsePesos(d.value), second, percent: Number(d.value), takeHome };
  const summary = lineSummary(sum, peso);
  const monthly = monthlyOf(sum);
  const picked = funds.find((f) => f.id === d.fund);
  const goal = d.fund === FUND_NEW ? parsePesos(d.fundCap) : picked?.target != null ? Math.max(0, picked.target - picked.balance) : undefined;
  const months = savings && monthly && goal ? goalMonths(goal, monthly) : null;

  const setRule = (v: Draft["rule"]) => set({ rule: v, tick: v === "rest" ? "none" : d.tick, value: (v === "pct") !== (d.rule === "pct") ? "" : d.value });
  const rulePick = (
    <div><span className="v-kitlab" style={{ marginBottom: 6 }}>How it is set</span>
      <SlideSwitch label="How it is set" value={d.rule} options={rules.map(([value, label]) => ({ value, label }))} onChange={(v) => setRule(v as Draft["rule"])} />
    </div>
  );
  const big = (label: string, value: string, onChange: (v: string) => void, unit: "₱" | "%", placeholder = "0.00") => (
    <label className="v-field"><span className="v-flab">{label}</span>
      <span className="v-ls-amt">{unit === "₱" ? <i>₱</i> : null}<input value={value} inputMode="decimal" placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />{unit === "%" ? <i>%</i> : null}</span>
    </label>
  );
  const amounts =
    d.rule === "rest" ? <div className="v-note">No amount to enter: it takes whatever the other lines leave.</div>
    : d.rule === "pct" ? big("Percent of take-home", d.value, (v) => set({ value: v }), "%", "0")
    : d.cutoff === "both" ? (
      <div>
        <div className="v-grid2 v-keep2">
          {big("1st cutoff", d.value, (v) => set({ value: v }), "₱")}
          {big("2nd cutoff", d.valueSecond, (v) => set({ valueSecond: v }), "₱", d.value || "0.00")}
        </div>
        <div className="v-xs v-muted" style={{ marginTop: 4 }}>Leave the 2nd empty if it is the same as the 1st.</div>
      </div>
    ) : big("Amount", d.value, (v) => set({ value: v }), "₱");
  const cutoffPick = (
    <div><span className="v-kitlab" style={{ marginBottom: 6 }}>Which cutoff</span>
      <SlideSwitch label="Which cutoff" value={d.cutoff} options={[{ value: "first", label: "1st" }, { value: "second", label: "2nd" }, { value: "both", label: "Both" }]} onChange={(v) => set({ cutoff: v as Draft["cutoff"] })} />
    </div>
  );
  const category = (
    <div className="v-field"><span className="v-flab">Category</span>
      <Pick label="Category" value={d.categoryId} options={categories.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => set({ categoryId: v })} />
    </div>
  );
  const account = (label: string) => (
    <CardStack label={label} noneLabel="Nowhere, just a limit" value={d.accountId} accounts={accounts.map((x) => ({ id: x.id, name: x.name, kind: x.kind === "ewallet" ? "E-wallet" : (x.kind ?? ""), color: x.color ?? stableColor(x.id, ACCOUNT_FALLBACK), balanceText: "" }))} onChange={(v) => set({ accountId: v })} />
  );
  const bandNote =
    d.rule === "rest" ? "Takes whatever the other lines leave."
    : monthly === null ? (d.rule === "pct" ? "Enter a percent." : "Enter an amount.")
    : d.rule === "pct" ? `${d.value}% of take-home`
    : d.cutoff === "both" ? `${peso(sum.first!)} in the 1st · ${peso(sum.second ?? sum.first!)} in the 2nd`
    : `In the ${d.cutoff === "first" ? "1st" : "2nd"} cutoff`;
  const section = (title: string, children: React.ReactNode) => <div className="v-sec"><span className="v-kitlab">{title}</span>{children}</div>;
  const daily = <Switch label="Counts toward daily spend" hint="Safe-to-spend on Now includes it." on={d.daily} onChange={(v) => set({ daily: v })} />;
  const officeDay = d.rule === "rest" ? null : (
    <div className="v-stack" style={{ gap: 8 }}>
      <Switch label="Office-day cost" hint="Commute or food on office days." on={d.tick !== "none"} onChange={(v) => set({ tick: v ? "rto" : "none" })} />
      {d.tick !== "none" ? (
        <>
          <div className="v-seg" role="group" aria-label="Kind of office-day cost">
            <button type="button" aria-pressed={d.tick === "rto"} onClick={() => set({ tick: "rto" })}>Usual days</button>
            <button type="button" aria-pressed={d.tick === "rto_contingency"} onClick={() => set({ tick: "rto_contingency" })}>Contingency</button>
          </div>
          <div className="v-xs v-muted">{d.tick === "rto" ? "Part of the day's budget. Several lines can share it." : "Extra office days are paid from this line's pool. Only one line can be the contingency."}</div>
        </>
      ) : null}
    </div>
  );
  const paidBack = (
    <div className="v-stack" style={{ gap: 10 }}>
      <Switch label="Paid back to you" hint="Someone reimburses this each month. The deposit frees up that cutoff's money." on={d.rbOn} onChange={(v) => set({ rbOn: v })} />
      {d.rbOn ? (
        <>
          <div className="v-grid2">
            <label className="v-field"><span className="v-flab">Each month (₱)</span><input value={d.rbAmount} inputMode="decimal" placeholder="0.00" onChange={(e) => set({ rbAmount: e.target.value })} /></label>
            <label className="v-field"><span className="v-flab">Deposit day (optional)</span><input value={d.rbDay} inputMode="numeric" maxLength={2} placeholder="17" onChange={(e) => set({ rbDay: e.target.value })} /></label>
          </div>
          <div className="v-field"><span className="v-flab">Deposited in</span>
            <div className="v-seg" role="group" aria-label="Deposited in">
              {([["first", "1st cutoff"], ["second", "2nd cutoff"]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={d.rbCutoff === v} onClick={() => set({ rbCutoff: v })}>{l}</button>)}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
  const dates = (
    <>
      <div className="v-grid2 v-keep2">
        <div className="v-field"><span className="v-flab">Starts</span><MonthPicker label="Starts" value={d.startsOn} min={`${thisYear - 5}-01`} max={`${thisYear + 15}-12`} clearable placeholder="No start" onChange={(v) => set({ startsOn: v })} /></div>
        <div className="v-field"><span className="v-flab">Ends</span><MonthPicker label="Ends" value={d.endsOn} min={`${thisYear - 5}-01`} max={`${thisYear + 15}-12`} clearable placeholder="No end" onChange={(v) => set({ endsOn: v })} /></div>
      </div>
      <Switch label="Draft" hint="Left out of every total until turned off." on={d.isDraft} onChange={(v) => set({ isDraft: v })} />
    </>
  );
  const fundCard = (value: string, mark: React.ReactNode, title: string, sub: string) => (
    <button key={value} type="button" className="v-ls-fund" aria-pressed={d.fund === value} onClick={() => set({ fund: value })}>
      {mark}<span><b>{title}</b><span className="v-xs v-muted">{sub}</span></span>
    </button>
  );
  const fundArea = d.rule === "rest" ? null : (
    <>
      <div className="v-field"><span className="v-flab">Which fund is this for?</span>
        <div className="v-ls-funds" role="group" aria-label="Savings fund">
          {funds.map((f, i) => fundCard(f.id, <i className="v-dot" style={{ background: f.color ?? FUND_COLORS[i % FUND_COLORS.length] }} />, f.name, f.target ? `${peso(f.balance)} of ${peso(f.target)}` : `${peso(f.balance)} saved`))}
          {fundCard(FUND_NEW, <span className="v-pos" aria-hidden="true"><b>+</b></span>, "Create a new fund", "Named after this line")}
          {fundCard(FUND_NONE, <span className="v-muted" aria-hidden="true">–</span>, "No fund", "Shared savings, split by your fund rules")}
        </div>
      </div>
      {d.fund === FUND_NEW ? (
        <div className="v-grid2">
          <label className="v-field"><span className="v-flab">Fund name</span><input value={d.fundName} placeholder={d.name || "Same as the line"} maxLength={40} onChange={(e) => set({ fundName: e.target.value })} /></label>
          <label className="v-field"><span className="v-flab">Goal (₱, optional)</span><input value={d.fundCap} inputMode="decimal" placeholder="No goal" onChange={(e) => set({ fundCap: e.target.value })} /></label>
        </div>
      ) : d.fund !== "" && d.fund !== FUND_NONE ? <div className="v-xs v-muted">The same line in your other budgets is linked too, if it has no fund yet.</div> : null}
    </>
  );
  const into = !savings || d.rule === "rest" ? "" : d.fund === FUND_NEW ? " Goes into the new fund." : picked ? ` Goes into ${picked.name}.` : "";

  return (
    <div className="v-qa v-ls" style={{ "--g": color } as React.CSSProperties} inert={busy}>
      <div className="v-grab" aria-hidden="true" />
      <div className="v-ls-head">
        <div className="v-grow"><SheetHead icon="₱" color="var(--g)" title={d.id ? words.edit : words.add} titleId="edt" sub={words.sub} onClose={onClose} /></div>
      </div>
      <div className="v-ls-body">
        <Band label="Each month" value={monthly === null ? "—" : peso(monthly)} sub={bandNote} />
        {section("What", <>
          <label className="v-field"><span className="v-flab">{words.nameLabel}</span><input value={d.name} maxLength={60} placeholder={words.example} onChange={(e) => set({ name: e.target.value })} autoFocus={!d.id} /></label>
          {category}
        </>)}
        {section("How much", <>
          {savings ? null : rulePick}
          {amounts}
          {cutoffPick}
        </>)}
        {savings && d.rule !== "rest" ? section("Where it goes", fundArea) : null}
        {kind === "essentials" ? section("Money moves", <>{account("Paid from or sent to")}{officeDay}{paidBack}</>) : null}
        {kind === "wants" ? daily : null}
        <details className="v-ls-more" open={openMore}>
          <summary><span>More options <span aria-hidden="true">▾</span></span><small>{words.more}</small></summary>
          <div className="v-stack" style={{ gap: 14 }}>
            {savings ? <>{rulePick}{account("Move it to (optional)")}</> : null}
            {kind === "wants" ? account("Send it to (optional)") : null}
            {kind === "essentials" ? daily : null}
            {savings && had.daily ? daily : null}
            {kind !== "essentials" && had.tick ? officeDay : null}
            {kind !== "essentials" && had.rb ? paidBack : null}
            {dates}
          </div>
        </details>
      </div>
      <div className="v-ls-foot">
        <div className="v-sm" aria-live="polite">{summary.strong ? <b>{summary.strong}</b> : null}{summary.rest}{into}{months ? ` At this pace the goal takes ${months} month${months === 1 ? "" : "s"}.` : ""}</div>
        {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
        <div className="v-row">
          <button type="button" className="v-btn v-pri v-grow" disabled={busy} aria-busy={busy && !removing} onClick={onSave}>{busy && !removing ? "Saving…" : error ? "Try again" : d.id ? "Save line" : "Add line"}</button>
          {d.id ? <button type="button" className="v-btn" disabled={busy} aria-busy={busy && removing} onClick={onDelete}>Delete</button> : null}
        </div>
      </div>
    </div>
  );
}

function Switch({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="v-row" style={{ gap: 12, minHeight: 48 }}>
      <span className="v-grow"><b>{label}</b><span className="v-xs v-muted" style={{ display: "block" }}>{hint}</span></span>
      <button type="button" className="v-sw" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />
    </div>
  );
}
