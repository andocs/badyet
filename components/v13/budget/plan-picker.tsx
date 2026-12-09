"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, useTransition } from "react";
import { addPlan, editPlan, removePlan } from "@/app/(v13)/budget/actions";
import { cutoffRefLabel, type PlanSpan } from "@/lib/budget/plans";
import { useConfirm, useToast } from "../feedback";
import { V13Icon } from "../icons";
import { Pick } from "../pick";
import { Popover } from "../popover";
import { SheetHead } from "../sheet";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthText = (m: string) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

/** The next 36 months from this one, for the plan date pickers. */
function monthsFrom(start: string): string[] {
  const out: string[] = [];
  let y = Number(start.slice(0, 4));
  let m = Number(start.slice(5, 7));
  for (let i = 0; i < 36; i += 1) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

interface Form { id: string | null; name: string; fromMonth: string; fromCut: string; toMonth: string; toCut: string }

/** What the budget shown is, behind an "i" beside the figure's title. */
export function BudgetInfo({ plan }: { plan: PlanSpan | null }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button ref={btn} type="button" className="v-binfo" aria-label="About this budget" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>i</button>
      <Popover anchor={btn} open={open} onClose={close} label="About this budget">
        <p className="v-binfotext">
          {plan
            ? <><b>{plan.name}</b> replaces the normal budget from the {cutoffRefLabel(plan.from)} to the {cutoffRefLabel(plan.to)}. Changes here only change this plan. Plans apply by date.</>
            : <><b>Normal budget</b> applies to every cutoff no plan covers. A plan is a whole budget for a range of cutoffs, such as a trip, and takes over by date.</>}
        </p>
      </Popover>
    </>
  );
}

/** Which budget the card and board show (the normal one or a plan), and making, changing or deleting plans. */
export function PlanPicker({ plans, selected, activeNow, thisMonth }: { plans: PlanSpan[]; selected: string | null; activeNow: string | null; thisMonth: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const btn = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const toast = useToast();
  const ask = useConfirm();
  const months = monthsFrom(thisMonth);
  const sel = plans.find((p) => p.id === selected) ?? null;
  const closeMenu = useCallback(() => setOpen(false), []);
  const closeForm = () => dialog.current?.close();

  const show = (f: Form) => {
    setOpen(false);
    setError(null);
    setForm(f);
    dialog.current?.showModal();
  };
  const openNew = () => show({ id: null, name: "", fromMonth: thisMonth, fromCut: "first", toMonth: months[2]!, toCut: "second" });
  const openEdit = (p: PlanSpan) => show({ id: p.id, name: p.name, fromMonth: p.from.month, fromCut: p.from.cutoff, toMonth: p.to.month, toCut: p.to.cutoff });
  const choose = (id: string | null) => {
    setOpen(false);
    router.push(`/budget?p=${id ?? "normal"}`, { scroll: false });
  };
  const save = () =>
    start(async () => {
      if (!form) return;
      setError(null);
      const body = { name: form.name, from: { month: form.fromMonth, cutoff: form.fromCut }, to: { month: form.toMonth, cutoff: form.toCut } };
      const r = form.id ? await editPlan({ ...body, id: form.id }) : await addPlan(body);
      if (r.error) return setError(r.error);
      closeForm();
      toast(form.id ? "Plan saved." : "Plan created.");
      if (!form.id && "id" in r && r.id) router.push(`/budget?p=${r.id}`);
    });
  const del = async (p: PlanSpan) => {
    setOpen(false);
    if (!(await ask({ title: `Delete “${p.name}”?`, message: "The normal budget applies to those cutoffs again.", goes: "The plan and its lines", stays: "Past spending", confirmLabel: "Delete plan", danger: true }))) return;
    start(async () => {
      const r = await removePlan(p.id);
      if (r.error) return toast(r.error, "bad");
      toast("Plan deleted.");
      if (p.id === selected) router.push("/budget?p=normal");
    });
  };

  const row = (id: string | null, name: string, dates: string, plan: PlanSpan | null) => (
    <div key={id ?? "normal"} className={`v-planline${selected === id ? " v-on" : ""}`}>
      <button type="button" className="v-planpick" aria-current={selected === id ? "true" : undefined} onClick={() => choose(id)}>
        <b>{name}{activeNow === id ? <span className="v-pill v-ok">in force</span> : null}</b>
        <span>{dates}</span>
      </button>
      {plan ? (
        <>
          <button type="button" className="v-planico" aria-label={`Edit ${name}`} onClick={() => openEdit(plan)}><V13Icon name="edit" /></button>
          <button type="button" className="v-planico v-del" aria-label={`Delete ${name}`} disabled={busy} onClick={() => del(plan)}><V13Icon name="trash" /></button>
        </>
      ) : null}
    </div>
  );

  const cutPick = (label: string, month: string, cut: string, set: (m: string, c: string) => void) => (
    <fieldset className="v-row v-wrap" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
      <legend className="v-lbl" style={{ marginBottom: 4 }}>{label}</legend>
      <span className="v-pickrow">
        <Pick label={`${label}: month`} value={month} options={[...new Set([month, ...months])].sort().map((m) => ({ value: m, label: monthText(m) }))} onChange={(v) => set(v, cut)} />
        <Pick label={`${label}: cutoff`} value={cut} options={[{ value: "first", label: "1st cutoff" }, { value: "second", label: "2nd cutoff" }]} onChange={(v) => set(month, v)} />
      </span>
    </fieldset>
  );

  return (
    <>
      <button ref={btn} type="button" className="v-planbtn" aria-haspopup="dialog" aria-expanded={open} aria-busy={busy} onClick={() => setOpen((o) => !o)}>
        <small>Budget</small>
        <b>{sel?.name ?? "Normal budget"}</b>
        <span aria-hidden="true">▾</span>
      </button>
      <Popover anchor={btn} open={open} onClose={closeMenu} label="Budgets">
        <div className="v-planmenu">
          {row(null, "Normal budget", "Every cutoff no plan covers", null)}
          {plans.map((p) => row(p.id, p.name, `${cutoffRefLabel(p.from)} to ${cutoffRefLabel(p.to)}`, p))}
          <button type="button" className="v-plannew" onClick={openNew}>+ New plan</button>
        </div>
      </Popover>

      <dialog ref={dialog} className="v-fdlg" aria-labelledby="plf" onClick={(e) => e.target === dialog.current && !busy && closeForm()} onCancel={(e) => { if (busy) e.preventDefault(); }} onClose={() => setForm(null)}>
        {form ? (
          <div className="v-qa" inert={busy}>
            <SheetHead icon="◔" title={form.id ? "Edit plan" : "New budget plan"} titleId="plf" sub="A whole budget for a range of cutoffs" onClose={closeForm} />
            <div className="v-frm">
              <label className="v-field"><span className="v-flab">Name</span><input value={form.name} maxLength={40} placeholder="e.g. Japan trip" onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              {cutPick("Starts", form.fromMonth, form.fromCut, (m, c) => setForm({ ...form, fromMonth: m, fromCut: c }))}
              {cutPick("Ends (included)", form.toMonth, form.toCut, (m, c) => setForm({ ...form, toMonth: m, toCut: c }))}
              {!form.id ? <div className="v-note">Your current budget lines are copied into the plan. Change them after.</div> : null}
              {error ? <p className="v-flag v-bad" role="alert" style={{ margin: 0 }}>{error}</p> : null}
              <button type="button" className="v-btn v-pri" disabled={busy || form.name.trim() === ""} aria-busy={busy} onClick={save}>{form.id ? "Save plan" : "Create plan"}</button>
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
