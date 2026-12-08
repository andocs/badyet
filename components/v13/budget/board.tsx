"use client";

import { useRef, useState, useTransition } from "react";
import { deleteLine, markReimbursement, saveLine } from "@/app/(v13)/budget/actions";
import { money } from "@/lib/domain/money";
import { applyMoves, type Move } from "@/lib/budget/moves";
import type { ReimbursementStatus } from "@/lib/budget/reimburse";
import { withPayroll, type PayrollRow } from "@/lib/budget/payroll";
import { cutoffText, groupsForCutoff, ruleText, type GroupView } from "@/lib/budget/view";
import { sheetKind } from "@/lib/budget/line-sheet";
import type { FundOption } from "@/lib/funds/cards";
import { LineSheet, blankDraft, draftOf, toLine, type Draft } from "./line-sheet";
import { useConfirm, useToast } from "../feedback";
import { Money } from "../money";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ymLabel = (m: string) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

interface Option { id: string; name: string }
/** The budget lines by group, and the editor sheet. Tap a line to edit it. */
export function BudgetBoard({ groups: monthGroups, colors, categories, accounts, showSpent, takeHome, cutoff = null, cutoffTakeHome = 0, planId = null, payroll = {}, moves = [], reimbursements = [], funds = [] }: { /** This month's reimbursements, when this month is shown. */ reimbursements?: ReimbursementStatus[] } & { /** Savings funds a savings line can go into. */ funds?: FundOption[] } & { /** Office-day money moved this month. */ moves?: Move[] } & { /** Payslip deductions shown under the budget category they are set to, by category id. */ payroll?: Record<string, PayrollRow[]>; groups: GroupView[]; colors: string[]; categories: (Option & { groupId: string })[]; accounts: (Option & { kind?: string; color?: string | null })[]; showSpent: boolean; takeHome: number; cutoff?: "first" | "second" | null; cutoffTakeHome?: number; planId?: string | null }) {
  // One cutoff's view: each line at its amount in that cutoff, lines with nothing in it left out, totals and shares of that cutoff's take-home.
  const [marking, startMark] = useTransition();
  const mark = (input: { lineId: string; month: string; cutoff: "first" | "second"; received: boolean; postponed: boolean }) =>
    startMark(async () => {
      const r = await markReimbursement(input);
      if (r.error) toast(r.error, "bad");
    });
  const moved = applyMoves(cutoff ? groupsForCutoff(monthGroups, cutoff, cutoffTakeHome) : monthGroups, moves, cutoff);
  const groups: GroupView[] = withPayroll(moved.groups, payroll, cutoff ? cutoffTakeHome : takeHome, cutoff);
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  // Which of the two buttons is running, so only the pressed one spins.
  const [removing, setRemoving] = useState(false);
  const ask = useConfirm();
  const toast = useToast();
  const set = (c: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...c } : d));

  const open = (d: Draft) => {
    setError(null);
    setDraft(d);
    dialog.current?.showModal();
  };
  const close = () => dialog.current?.close();
  // The open line's group decides which sheet it gets.
  const group = draft ? monthGroups.find((g) => g.id === categories.find((c) => c.id === draft.categoryId)?.groupId) : undefined;
  const kind = group ? sheetKind(group) : "essentials";

  const save = () => {
    if (!draft) return;
    setError(null);
    const line = toLine(draft, kind);
    if ("error" in line) return setError(line.error);
    setRemoving(false);
    start(async () => {
      const r = await saveLine({ planId, ...line });
      if (r.error) setError(r.error);
      else { close(); toast("Line saved."); }
    });
  };
  const remove = async () => {
    if (!draft?.id) return;
    if (!(await ask({ title: `Delete “${draft.name || "this line"}”?`, message: "This cannot be undone.", goes: "The line and its raise top-ups", stays: "Past spending", confirmLabel: "Delete line", danger: true }))) return;
    setRemoving(true);
    start(async () => {
      const r = await deleteLine(draft.id!);
      if (r.error) setError(r.error);
      else { close(); toast("Line deleted."); }
    });
  };

  return (
    <>
      {groups.map((g, gi) => {
        const color = colors[gi % colors.length]!;
        const first = categories.find((c) => c.groupId === g.id);
        return (
          <section key={g.id} className="v-card v-grp" style={{ "--g": color } as React.CSSProperties} aria-label={g.name}>
            <header className="v-gh">
              <div className="v-row v-sp"><h2><i className="v-dot" style={{ background: color }} />{g.name}</h2><b className="v-num v-big2"><Money value={g.total} /></b></div>
              <div className="v-bar" role="img" aria-label={`${Math.round(g.share)} percent of take-home`}><i style={{ width: `${g.share}%`, background: color }} /></div>
              <div className="v-row v-sp v-xs v-muted"><span>{Math.round(g.share)}% of {cutoff ? "the cutoff's " : ""}take-home · {g.lines.filter((l) => l.amount !== null).length} lines</span>{showSpent ? <span className="v-num"><Money value={g.spentTotal} /> sent or spent so far</span> : null}</div>
            </header>
            <div className="v-blh" aria-hidden="true"><span>Line</span><span>Rule</span><span>Cutoff</span><span style={{ textAlign: "right" }}>{cutoff === "first" ? "1st cutoff" : cutoff === "second" ? "2nd cutoff" : "This month"}</span></div>
            {g.lines.map((l) => {
              const pc = showSpent && l.spent && l.amount ? Math.min(100, (l.spent.amount / l.amount) * 100) : 0;
              return (
                <div key={l.id} className="v-bl" role="button" tabIndex={0} onClick={() => open(draftOf(l, funds))} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open(draftOf(l, funds))} aria-label={`Edit ${l.name}`}>
                  <span className="v-bn">
                    <i className="v-dot" style={{ background: color }} />
                    <span>
                      <b>{l.name}</b>
                      <small>{l.categoryName}{l.accountName ? ` → ${l.accountName}` : ""}{g.feedsSavings && funds.some((f) => f.id === l.fundId) ? ` · into ${funds.find((f) => f.id === l.fundId)!.name} fund` : ""}</small>
                      {l.topUps.length > 0 ? <span className="v-pill v-ok">+<Money value={money(l.topUps.reduce((t, x) => t + x.amount, 0))} /> from a raise</span> : null}
                      {l.startsOn ? <span className="v-pill v-warn">starts {ymLabel(l.startsOn)}</span> : null}
                      {l.endsOn ? <span className="v-pill v-warn">ends {ymLabel(l.endsOn)}</span> : null}
                      {l.isDraft ? <span className="v-pill v-est">draft</span> : null}
                      {l.kind === "rto" ? <span className="v-pill">RTO day</span> : l.kind === "rto_contingency" ? <span className="v-pill">RTO contingency</span> : null}
                      {l.countsToDaily ? <span className="v-pill">daily</span> : null}
                    </span>
                  </span>
                  <span className="v-br"><span className="v-pill v-rl">{ruleText(l)}</span></span>
                  <span className="v-bcut">
                    <span className="v-cutp" role="img" aria-label={cutoffText(l.cutoff)}>
                      <i className={l.cutoff !== "second" ? "v-on" : ""}>1</i><i className={l.cutoff !== "first" ? "v-on" : ""}>2</i>
                    </span>
                  </span>
                  <span className="v-ba">
                    <b className="v-num">{l.amount === null ? "—" : <Money value={l.amount} />}</b>
                    {!cutoff && l.perCutoff && l.cutoff === "both" && l.perCutoff.first !== l.perCutoff.second ? <small className="v-num">1st <Money value={l.perCutoff.first} /> · 2nd <Money value={l.perCutoff.second} /></small> : null}
                    {(moved.notes[l.id] ?? []).map((n) => <small key={`${n.text}${n.counted}`} className={`v-num ${n.amount < 0 ? "v-neg" : "v-pos"}`}><Money value={money(n.amount)} signed /> {n.text}{n.counted ? "" : " (saved balance)"}</small>)}
                    {(() => {
                      if (!l.reimburse) return null;
                      const when = l.reimburse.day ? ` on the ${l.reimburse.day}` : ` in the ${l.reimburse.cutoff === "first" ? "1st" : "2nd"} cutoff`;
                      const r = reimbursements.find((x) => x.lineId === l.id);
                      if (!r || r.state === "expected") return <small>back <Money value={money(r?.amount ?? l.reimburse.amount)} />{when}{r && r.carried > 0 ? " (incl. postponed)" : ""}</small>;
                      // Inside a row that opens the editor, so each button keeps its click and keys to itself.
                      const button = (text: string, received: boolean, postponed: boolean) => (
                        <button type="button" className="v-btn v-sm v-ghost" disabled={marking} onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); mark({ lineId: r.lineId, month: r.month, cutoff: r.cutoff, received, postponed }); }}>{text}</button>
                      );
                      return (
                        <small className={r.state === "received" ? "v-pos" : "v-warnt"}>
                          {r.state === "received" ? "Received " : r.state === "postponed" ? "Postponed " : "Waiting for "}<Money value={money(r.amount)} />{r.state === "postponed" ? " to next month" : r.carried > 0 ? " (incl. postponed)" : ""}{" "}
                          {r.state === "waiting" ? <>{button("Mark received", true, false)}{button("Postponed?", false, true)}</> : button(r.state === "received" ? "Not yet" : "Undo", false, false)}
                        </small>
                      );
                    })()}
                    {showSpent && l.spent && l.amount ? (
                      <>
                        <span className="v-bar" role="img" aria-label={`${Math.round(pc)} percent ${l.spent.word}`}><i style={{ width: `${pc}%`, background: color }} /></span>
                        <small><Money value={l.spent.amount} /> {l.spent.word}</small>
                      </>
                    ) : null}
                  </span>
                </div>
              );
            })}
            {(moved.rows[g.id] ?? []).map((r) => (
              <div key={r.key} className="v-bl" aria-label={r.label} style={{ cursor: "default" }}>
                <span className="v-bn"><i className="v-dot" style={{ background: color, opacity: 0.45 }} /><span><b>{r.label}</b><span className="v-xs v-muted" style={{ display: "block" }}>{r.counted ? "office-day money you moved" : "from a pool's saved balance, not in the total"}</span></span></span>
                <span className="v-br"><span className="v-pill v-rl">Moved</span></span>
                <span className="v-bcut">
                  <span className="v-cutp" role="img" aria-label={cutoffText(r.cutoff)}>
                    <i className={r.cutoff !== "second" ? "v-on" : ""}>1</i><i className={r.cutoff !== "first" ? "v-on" : ""}>2</i>
                  </span>
                </span>
                <span className="v-ba"><b className={`v-num ${r.amount < 0 ? "v-neg" : "v-pos"}`}><Money value={money(r.amount)} signed /></b></span>
              </div>
            ))}
            {(payroll[g.id] ?? []).filter((d) => !cutoff || d[cutoff] > 0).map((d) => (
              <div key={`${d.kind}-${d.label}`} className="v-bl" aria-label={`${d.label}, taken from your payslip`} style={{ cursor: "default" }}>
                <span className="v-bn"><i className="v-dot" style={{ background: color, opacity: 0.45 }} /><span><b>{d.label}</b><span className="v-xs v-muted" style={{ display: "block" }}>from your payslip</span></span></span>
                <span className="v-br"><span className="v-pill v-rl">Payslip</span></span>
                <span className="v-bcut">
                  <span className="v-cutp" role="img" aria-label={cutoffText(d.cutoff)}>
                    <i className={d.cutoff !== "second" ? "v-on" : ""}>1</i><i className={d.cutoff !== "first" ? "v-on" : ""}>2</i>
                  </span>
                </span>
                <span className="v-ba">
                  <b className="v-num"><Money value={money(cutoff ? d[cutoff] : d.amount)} /></b>
                  {!cutoff && d.cutoff === "both" && d.first !== d.second ? <small className="v-num">1st <Money value={money(d.first)} /> · 2nd <Money value={money(d.second)} /></small> : null}
                </span>
              </div>
            ))}
            <button type="button" className="v-btn v-sm v-ghost" style={{ marginTop: 8 }} onClick={() => open(blankDraft(sheetKind(g), first!.id))} disabled={!first} title={first ? undefined : "Add a category to this group first"}>+ Line in {g.name}</button>
          </section>
        );
      })}

      <dialog ref={dialog} className="v-dlg" aria-labelledby="edt" onClick={(e) => e.target === dialog.current && !busy && close()} onCancel={(e) => { if (busy) e.preventDefault(); }}>
        {draft && group ? (
          <LineSheet
            key={draft.id ?? group.id}
            draft={draft}
            kind={kind}
            color={colors[Math.max(0, monthGroups.findIndex((g) => g.id === group.id)) % colors.length]!}
            categories={categories.filter((c) => c.groupId === group.id)}
            accounts={accounts}
            funds={funds}
            takeHome={takeHome}
            error={error}
            busy={busy}
            removing={removing}
            set={set}
            onClose={close}
            onSave={save}
            onDelete={remove}
          />
        ) : null}
      </dialog>
    </>
  );
}
