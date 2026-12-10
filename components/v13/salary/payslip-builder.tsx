"use client";

import { useRouter } from "next/navigation";
import { useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { removeMonthEditsAction, saveMonthEditsAction, saveTemplates, setAllowance } from "@/app/(v13)/pay/actions";
import { fromSave, isDirty, monthSave } from "@/lib/pay/builder-save";
import { changedKeys, editKey, strandedEdits, type BuilderLayout, type EditChange } from "@/lib/pay/month-edits";
import { addMonths, type IsoDate, type YearMonth } from "@/lib/domain/dates";
import { money, parsePesos, type Money as MoneyValue } from "@/lib/domain/money";
import { planBonuses } from "@/lib/engine/bonus";
import { payForMonth } from "@/lib/engine/projection";
import { applyYearTax, taxBreakdown, templateFor, type Payslip, type PayslipLineSpec, type PayslipTemplate } from "@/lib/engine/payslip";
import { backdatedStart, yearTax } from "@/lib/engine/projection";
import { type PayCutoff, type PayslipEdit } from "@/lib/engine/types";
import { isActual } from "@/lib/pay/status";
import { SSS_REGULAR_MAX_MSC, sssMonthlySalaryCredit } from "@/lib/pay/contributions";
import { TAX_ROWS } from "@/lib/pay/tax-table";
import { salaryAt, type SalaryInput } from "@/lib/salary/view";
import { Money } from "../money";
import { MonthPicker } from "../pickers";
import { Popover } from "../popover";
import { SalaryDialog } from "./salary-dialog";
import { YearCard } from "./year-card";

interface Draft {
  key: string;
  spec: PayslipLineSpec;
}
type Drafts = Record<PayCutoff, Draft[]>;

let counter = 0;
const draftsFrom = (t: PayslipTemplate): Draft[] => t.lines.map((spec) => ({ key: `d${counter++}`, spec: { ...spec } }));
const fresh = (templates: readonly PayslipTemplate[], month: YearMonth): Drafts => ({
  first: draftsFrom(templateFor(templates, "first", month)),
  second: draftsFrom(templateFor(templates, "second", month)),
});
const MOVABLE = new Set(["sss", "philhealth", "pagibig", "penboost", "custom"]);

/**
 * The payslip builder: both cutoffs side by side for a month. Edit the layout (split of base and tax, where each deduction sits, your own
 * lines, amounts) and watch the take-home change; save it to apply from that month on. Allowances sit where their own setting says.
 */
export function PayslipBuilder({ input, paydays, month, months, today, fromPay = false, children }: { input: SalaryInput; paydays: { first: number; second: number }; month: YearMonth; months: { value: YearMonth; label: string }[]; today: IsoDate; /** Opened from the "Pay arrived?" reminder: saving goes back to it. */ fromPay?: boolean; /** Cards for the right column (savings plan, other deductions), starting at the top beside the hero. */ children?: React.ReactNode }) {
  const [drafts, setDrafts] = useState<Drafts>(() => fresh(input.templates, month));
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, start] = useTransition();
  // Moving an allowance to the other cutoff or switching Taxable shows in the payslips at once; the server catches up behind it.
  const [allowances, applyAllowance] = useOptimistic(input.allowances, (cur, c: { id: string; cutoff?: PayCutoff; taxable?: boolean }) =>
    cur.map((a) => (a.id === c.id ? { ...a, ...(c.cutoff ? { payslipCutoff: c.cutoff } : {}), ...(c.taxable !== undefined ? { taxable: c.taxable } : {}) } : a)),
  );
  const eff = useMemo(() => ({ ...input, events: backdatedStart(input.events, Number(month.slice(0, 4))), allowances }), [input, allowances, month]);
  // Changes that can only be for this month (amounts on lines the layout does not hold, and added lines), until saved.
  const [pending, setPending] = useState<EditChange[]>([]);
  const router = useRouter();
  const setOne = (c: EditChange) => setPending((p) => [...p.filter((x) => editKey(x) !== editKey(c)), c]);
  const dropOne = (cutoff: PayCutoff, source: string, label: string) => setPending((p) => p.filter((x) => editKey(x) !== editKey({ cutoff, source, label })));
  const [, startAllowance] = useTransition();
  const changeAllowance = (id: string, change: { cutoff?: PayCutoff; taxable?: boolean }) =>
    startAllowance(async () => {
      applyAllowance({ id, ...change });
      await setAllowance(id, change);
    });

  const templates = useMemo<PayslipTemplate[]>(
    () => [
      { cutoff: "first", effectiveMonth: month, lines: drafts.first.map((d) => d.spec) },
      { cutoff: "second", effectiveMonth: month, lines: drafts.second.map((d) => d.spec) },
    ],
    [drafts, month],
  );
  const salary = useMemo(() => salaryAt(eff, month), [eff, month]);
  const bonuses = useMemo(() => planBonuses(eff.bonusRules, eff.bonusInstances, (m) => salaryAt(eff, m), eff.settings, eff.assumptions, [month], eff.templates), [eff, month]);
  const year = Number(month.slice(0, 4));
  // The saved layout as it came, to tell which amounts you have changed on screen.
  const savedLayout = useMemo<BuilderLayout>(() => {
    const d = fresh(input.templates, month);
    return { first: d.first.map((x) => x.spec), second: d.second.map((x) => x.spec) };
  }, [input.templates, month]);
  const onScreen = useMemo<BuilderLayout>(() => ({ first: drafts.first.map((x) => x.spec), second: drafts.second.map((x) => x.spec) }), [drafts]);
  // A line you are changing shows what you typed, not its saved one-month amount.
  const settings = useMemo(() => {
    const changed = changedKeys(savedLayout, onScreen);
    const waiting: PayslipEdit[] = pending.map((c) => ({ ...c, month, amount: c.amount === null ? null : money(c.amount) }));
    const replaced = new Set(waiting.map((e) => `${e.month}|${editKey(e)}`));
    return { ...input.settings, monthEdits: [...(input.settings.monthEdits ?? []).filter((e) => !changed.has(editKey(e)) && !replaced.has(`${e.month}|${editKey(e)}`)), ...waiting] };
  }, [input.settings, savedLayout, onScreen, pending, month]);
  const tax = useMemo(() => yearTax({ ...eff, settings }, year), [eff, settings, year]);
  const pay = useMemo(() => {
    const worked = payForMonth({ ...eff, settings, templates: [...eff.templates.filter((t) => t.effectiveMonth !== month), ...templates] }, month, { includeExpected: true, withBonuses: true });
    return month.endsWith("-12") ? applyYearTax(worked, tax.difference) : worked;
  }, [salary, settings, bonuses, templates, month, tax]);
  // Each cutoff's tax is worked on its own taxable pay x 24.
  const working = useMemo(
    () => (["first", "second"] as const).map((c) => ({ cutoff: c, taxable: c === "first" ? pay.taxableFirst : pay.taxableSecond, ...taxBreakdown(TAX_ROWS, money(((c === "first" ? pay.taxableFirst : pay.taxableSecond) * 24) as number)) })),
    [pay],
  );

  const update = (cutoff: PayCutoff, key: string, change: Partial<PayslipLineSpec>) =>
    setDrafts((d) => ({ ...d, [cutoff]: d[cutoff].map((x) => (x.key === key ? { ...x, spec: { ...x.spec, ...change } } : x)) }));
  const move = (cutoff: PayCutoff, key: string) =>
    setDrafts((d) => {
      const other: PayCutoff = cutoff === "first" ? "second" : "first";
      const item = d[cutoff].find((x) => x.key === key);
      return item ? { [cutoff]: d[cutoff].filter((x) => x.key !== key), [other]: [...d[other], item] } as Drafts : d;
    });
  const remove = (cutoff: PayCutoff, key: string) => setDrafts((d) => ({ ...d, [cutoff]: d[cutoff].filter((x) => x.key !== key) }));
  const add = (cutoff: PayCutoff, spec: PayslipLineSpec) => setDrafts((d) => ({ ...d, [cutoff]: [...d[cutoff], { key: `d${counter++}`, spec }] }));

  const act = (fn: () => Promise<{ ok?: boolean; error?: string }>, done: string) => {
    setError(null);
    setNote(null);
    start(async () => {
      const r = await fn();
      if (r.error) setError(r.error);
      else if (fromPay) router.push("/?pay=acct");
      else setNote(done);
    });
  };
  const removeEdit = (cutoff: PayCutoff, source: string, label: string) => act(() => removeMonthEditsAction({ month, lines: [{ cutoff, source, label }] }), "Back to your usual amount for this month.");
  const asLine = (e: { cutoff: PayCutoff; source: string; label: string }) => ({ cutoff: e.cutoff, source: e.source, label: e.label });
  const rows = (lines: BuilderLayout["first"]) => lines.map((d) => ({ kind: d.kind, label: d.label, source: d.source as PayslipLineSpec["source"], shareBp: d.shareBp ?? null, amountOverride: d.amountOverride ?? null, ...(d.taxable ? { taxable: true } : {}) }));

  /** This payslip's changes, for this month only. */
  const saveMonth = (cutoff: PayCutoff) => {
    const r = monthSave(savedLayout, onScreen, pending, cutoff);
    if ("error" in r) {
      setNote(null);
      return setError(r.error);
    }
    act(async () => {
      const changed = new Set([...changedKeys(savedLayout, onScreen)].filter((k) => k.startsWith(`${cutoff}|`)));
      const left = strandedEdits(input.settings.monthEdits ?? [], month, savedLayout, changed);
      if (left.length > 0) {
        const gone = await removeMonthEditsAction({ month, lines: left.map(asLine) });
        if (gone.error) return gone;
      }
      const saved = await saveMonthEditsAction({ month, edits: r.edits });
      // The saved layout is unchanged, so this payslip goes back to it; the one-month amounts show on top.
      if (!saved.error) {
        setDrafts((d) => ({ ...d, [cutoff]: fresh(input.templates, month)[cutoff] }));
        setPending((p) => p.filter((x) => x.cutoff !== cutoff));
      }
      return saved;
    }, "Saved for this month only. Other months are unchanged.");
  };

  /** This payslip's layout, from this month on. */
  const saveFrom = (cutoff: PayCutoff) =>
    act(async () => {
      const { layout, moved } = fromSave(savedLayout, onScreen, cutoff);
      // An amount you are saving from this month on must not stay hidden behind an old one-month change.
      const changed = changedKeys(savedLayout, layout);
      const stale = [...(input.settings.monthEdits ?? []).filter((e) => e.month === month && changed.has(editKey(e))), ...strandedEdits(input.settings.monthEdits ?? [], month, savedLayout, changed)];
      if (stale.length > 0) {
        const r = await removeMonthEditsAction({ month, lines: stale.map(asLine) });
        if (r.error) return r;
      }
      const mine = (x: EditChange) => moved || x.cutoff === cutoff;
      const waiting = pending.filter(mine);
      if (waiting.length > 0) {
        const r = await saveMonthEditsAction({ month, edits: waiting });
        if (r.error) return r;
        setPending((p) => p.filter((x) => !mine(x)));
      }
      return saveTemplates({ month, first: rows(layout.first), second: rows(layout.second) });
    }, "Saved. This payslip repeats like this from this month on.");

  const total = (kind: "earning" | "deduction") => money([...pay.first.lines, ...pay.second.lines].filter((l) => l.kind === kind).reduce((s, l) => s + Number(l.amount), 0));

  const monthLabel = months.find((m) => m.value === month)?.label ?? month;
  const goMonth = (m: YearMonth) => (window.location.search = `?tab=payslip&month=${m}`);

  return (
    <div className="v-stack">
      <div className="v-row v-sp v-wrap v-pbhead">
        <div>
          <h2>Payslip builder</h2>
          <div className="v-lbl">Build each cutoff&apos;s payslip once. Regular lines repeat every month; bonuses appear in the month they land.</div>
        </div>
        <div className="v-row v-wrap" style={{ gap: 10, justifyContent: "flex-end" }}>
          <button type="button" className="v-iconbtn v-s" aria-label="Previous month" disabled={month <= months[0]!.value} onClick={() => goMonth(addMonths(month, -1))}>‹</button>
          <div style={{ minWidth: 150 }}><MonthPicker label="Month" value={month} min={months[0]!.value} max={months[months.length - 1]!.value} onChange={(v) => v && goMonth(v)} /></div>
          <button type="button" className="v-iconbtn v-s" aria-label="Next month" disabled={month >= months[months.length - 1]!.value} onClick={() => goMonth(addMonths(month, 1))}>›</button>
          {fromPay ? <button type="button" className="v-btn" onClick={() => router.push("/?pay=acct")}>Back to confirm pay</button> : null}
        </div>
      </div>

      <div className="v-pbgrid">
        <div className="v-stack">
          <section className="v-hero" aria-label="Take-home this month">
            <div className="v-lbl">Take-home pay, {monthLabel}</div>
            <div className="v-big v-num" style={{ fontSize: 34 }}><Money value={pay.takeHome} /></div>
            <div className="v-row v-wrap" style={{ gap: 8, marginTop: 6 }}>
              <span className="v-pill">Total earnings <Money value={total("earning")} /></span>
              <span className="v-pill">Total deductions <Money value={total("deduction")} /></span>
              <span className="v-pill">1st cutoff <Money value={pay.first.takeHome} /></span>
              <span className="v-pill">2nd cutoff <Money value={pay.second.takeHome} /></span>
            </div>
          </section>
          {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
          {note ? <p className="v-flag" role="status" style={{ background: "var(--tint)", color: "var(--accent-text)" }}>{note}</p> : null}
          {(["first", "second"] as const).map((c) => (
            <Slip key={c} cutoff={c} slip={pay[c]} payday={paydays[c]} drafts={drafts[c]} salary={salary} onAllowance={changeAllowance} onChange={(k, ch) => update(c, k, ch)} onMove={(k) => move(c, k)} onRemove={(k) => remove(c, k)} onAdd={(spec) => add(c, spec)} onRemoveEdit={(source, label, savedOn) => {
              const cutoff = savedOn ?? c;
              if (pending.some((x) => editKey(x) === editKey({ cutoff, source, label }))) dropOne(cutoff, source, label);
              else removeEdit(cutoff, source, label);
            }} actual={isActual(month, c, today, paydays)} monthEdits={(settings.monthEdits ?? []).filter((e) => e.month === month)} onMonthLine={setOne} monthLabel={monthLabel} dirty={isDirty(savedLayout, onScreen, pending, c)} busy={busy} onSaveMonth={() => saveMonth(c)} onSaveFrom={() => saveFrom(c)} />
          ))}
          <details className="v-card">
            <summary style={{ cursor: "pointer", fontWeight: 800, fontFamily: "var(--font-display)", fontSize: 18, minHeight: 32 }}>Income tax working</summary>
            
        <div style={{ marginTop: 10 }}>
          <p className="v-xs v-muted" style={{ margin: "0 0 8px" }}>Each cutoff is taxed on its own pay: taxable pay (base and taxable allowances, less the SSS, PhilHealth, Pag-IBIG and PenBoost taken in that cutoff) × 24, then the year&apos;s tax ÷ 24.</p>
          {working.map((w) => (
            <div key={w.cutoff} style={{ marginBottom: 12 }}>
              <div className="v-row v-sp v-sm" style={{ padding: "4px 0" }}>
                <b>{w.cutoff === "first" ? "1st" : "2nd"} cutoff: taxable pay <span className="amt">{fmt(w.taxable)}</span> × 24</b>
                <b><Money value={money((w.taxable * 24) as number)} /></b>
              </div>
              <div className="v-scrollx">
                <table className="v-br v-stacktable">
                  <thead><tr><th>Bracket</th><th>Amount in it</th><th>Rate</th><th>Tax</th></tr></thead>
                  <tbody>
                    {w.steps.map((st) => (
                      <tr key={st.lower} className={st.hit ? "v-hit" : ""} style={st.amountIn === 0 ? { color: "var(--muted)" } : undefined}>
                        <td data-label="Bracket">{fmt(st.lower)} to {st.upper === null ? "and above" : fmt(st.upper)}</td>
                        <td data-label="Amount in it" className="v-num">{st.amountIn === 0 ? "—" : <Money value={st.amountIn} />}</td>
                        <td data-label="Rate" className="v-num">{st.rateBp / 100}%</td>
                        <td data-label="Tax" className="v-num">{st.amountIn === 0 ? "—" : <Money value={st.tax} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="v-row v-sp v-sm" style={{ padding: "6px 0" }}><span>Tax for the year ÷ 24 = withheld this cutoff</span><b><Money value={w.cutoff === "first" ? pay.taxFirst : pay.taxSecond} /></b></div>
            </div>
          ))}
          {pay.oneTimeTaxable > 0 ? <p className="v-xs v-muted" style={{ margin: 0 }}>The 2nd cutoff also carries tax on {fmt(pay.oneTimeTaxable)} of one-time taxable pay, at the marginal rate.</p> : null}
          <div className="v-row v-sp v-sm"><span>Withheld this month</span><b><Money value={pay.tax} /></b></div>
        </div>

          </details>
        </div>
        <div className="v-stack v-pbside">
          <YearCard tax={tax} today={today} paydays={paydays} onMonth={goMonth} />
          {children}
        </div>
      </div>
    </div>
  );
}

/** "Save payslip" on a planned payslip: for this month only, or from this month on. */
function SaveMenu({ disabled, cutoffName, monthLabel, onMonth, onFrom }: { disabled: boolean; cutoffName: string; monthLabel: string; onMonth: () => void; onFrom: () => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={anchor} type="button" className="v-btn v-pri" disabled={disabled} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Save payslip ▾</button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} label="Save payslip" variant="list">
        <div className="v-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onMonth(); }}><b>Save for this month only</b><span>Only the {monthLabel} {cutoffName} changes.</span></button>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onFrom(); }}><b>Save from this month on</b><span>The {cutoffName} uses this from {monthLabel} onward.</span></button>
        </div>
      </Popover>
    </>
  );
}

/** A new line: its name, amount and side; an earning also says whether it is taxed. It waits on the payslip until you save. */
function AddLine({ sub, onClose, onAdd }: { sub: string; onClose: () => void; onAdd: (spec: PayslipLineSpec) => void }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [kind, setKind] = useState<"deduction" | "earning">("deduction");
  const [taxed, setTaxed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seg = <T extends string>(label: string, value: T, options: [T, string][], onChange: (v: T) => void) => (
    <div className="v-field" style={{ flex: 1 }}>
      <span className="v-flab">{label}</span>
      <div className="v-seg" role="group" aria-label={label} style={{ display: "flex", width: "100%" }}>
        {options.map(([v, text]) => <button key={v} type="button" style={{ flex: 1, whiteSpace: "nowrap" }} aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>)}
      </div>
    </div>
  );
  const type = seg("Type", kind, [["deduction", "Deduction"], ["earning", "Earning"]], setKind);
  return (
    <SalaryDialog open title="Add a line" sub={sub} onClose={onClose}>
      <label className="v-field"><span className="v-flab">Name</span><input value={name} maxLength={60} placeholder="Salary loan" onChange={(e) => setName(e.target.value)} autoFocus /></label>
      <label className="v-field"><span className="v-flab">Amount (₱)</span><input value={amount} inputMode="decimal" placeholder="0.00" onChange={(e) => setAmount(e.target.value)} /></label>
      {kind === "earning" ? (
        <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
          {type}
          {seg("Tax", taxed ? "yes" : "no", [["no", "Not taxed"], ["yes", "Taxable"]], (v) => setTaxed(v === "yes"))}
        </div>
      ) : type}
      {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
      <button type="button" className="v-btn v-pri" onClick={() => {
        const v = parsePesos(amount);
        if (!name.trim()) return setError("Give the line a name.");
        if (v === undefined || v <= 0) return setError("Enter an amount above zero.");
        onAdd({ kind, label: name.trim(), source: "custom", amountOverride: v, ...(kind === "earning" && taxed ? { taxable: true } : {}) });
        onClose();
      }}>Add line</button>
    </SalaryDialog>
  );
}

const fmt = (m: MoneyValue | number) => `₱${(Number(m) / 100).toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;

/** What a tapped line lets you change: its amount, the cutoff it sits in, or removing it. */
interface Editing {
  key?: string;
  allowanceId?: string;
  label: string;
  note: string;
  amount: string | null;
  canReset: boolean;
  canMove: boolean;
  custom: boolean;
  edited: boolean;
  editedFrom?: PayCutoff;
  source: string;
  /** The line is not on the layout, so a typed amount is for this month only. */
  monthOnly?: boolean;
}

function Slip({ cutoff, slip, payday, drafts, salary, actual, monthEdits, monthLabel, dirty, busy, onSaveMonth, onSaveFrom, onMonthLine, onAllowance, onChange, onMove, onRemove, onAdd, onRemoveEdit }: {
  actual: boolean; onMonthLine: (change: EditChange) => void; monthEdits: readonly PayslipEdit[];
  monthLabel: string; dirty: boolean; busy: boolean; onSaveMonth: () => void; onSaveFrom: () => void;
  cutoff: PayCutoff; slip: Payslip; payday: number; drafts: Draft[]; salary: ReturnType<typeof salaryAt>; onAllowance: (id: string, change: { cutoff?: PayCutoff; taxable?: boolean }) => void;
  onChange: (key: string, change: Partial<PayslipLineSpec>) => void; onMove: (key: string) => void; onRemove: (key: string) => void; onAdd: (spec: PayslipLineSpec) => void; onRemoveEdit: (source: string, label: string, savedOn?: PayCutoff) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const name2 = cutoff === "first" ? "1st cutoff" : "2nd cutoff";

  const describe = (spec: PayslipLineSpec): string =>
    spec.source === "base_share" ? `${(spec.shareBp ?? 5000) / 100}% of ${fmt(salary.base)}`
    : spec.source === "income_tax" ? "on this cutoff's own taxable pay"
    : spec.source === "custom" ? (spec.taxable ? "your line · taxable" : "your line")
    : spec.amountOverride != null ? "your own value, not from your salary"
    : spec.source === "sss" ? `SSS table, regular SS: 5% of salary credit ${fmt(money(Math.min(sssMonthlySalaryCredit(salary.base), SSS_REGULAR_MAX_MSC)))} a month`
    : spec.source === "penboost" ? `SSS table, MPF: 5% of the ${fmt(money(Math.max(0, sssMonthlySalaryCredit(salary.base) - SSS_REGULAR_MAX_MSC)))} of salary credit above ${fmt(money(SSS_REGULAR_MAX_MSC))} a month`
    : spec.source === "pagibig" ? "2% of your salary, up to ₱10,000"
    : spec.source === "philhealth" ? "2.5% of your base pay"
    : "from your payroll settings";

  const row = (i: number) => {
    const line = slip.lines[i]!;
    const d = drafts[i];
    // Lines you can change show their amount plain, as the edit box did; fixed deductions keep the minus.
    const sign = line.kind === "deduction" && !(d && d.spec.source !== "base_share") ? "−" : "";
    const amountText = (
      <span className="v-pla"><span className="v-fixedv">{sign}<Money value={line.amount} /></span></span>
    );
    const head = (note: React.ReactNode) => (
      <div className="v-grow v-nm">
        <b>{line.label}</b>
        {line.edited ? <small><span className="v-pill v-warn">This month only</span></small> : null}
        <small>{note}</small>
      </div>
    );
    if (d) {
      // Basic pay is set by its share of the base, so a typed amount on it is for this month only.
      if (d.spec.source === "base_share") {
        return (
          <button key={d.key} type="button" className="v-plr v-plt" onClick={() => setEditing({ label: line.label, note: describe(d.spec), amount: (Number(line.amount) / 100).toFixed(2), canReset: false, canMove: false, custom: false, edited: !!line.edited, editedFrom: line.editedFrom, source: "base_share", monthOnly: true })} aria-label={`Change ${line.label}`}>
            {head(describe(d.spec))}
            {amountText}
            <span className="v-plc" aria-hidden="true">›</span>
          </button>
        );
      }
      const movable = MOVABLE.has(d.spec.source);
      const custom = d.spec.source === "custom";
      return (
        <button key={d.key} type="button" className="v-plr v-plt" onClick={() => setEditing({ key: d.key, label: line.label, note: describe(d.spec), amount: (Math.abs(Number(line.amount)) / 100).toFixed(2), canReset: !custom && d.spec.amountOverride != null, canMove: movable, custom, edited: !!line.edited, editedFrom: line.editedFrom, source: d.spec.source })} aria-label={`Change ${line.label}`}>
          {head(describe(d.spec))}
          {amountText}
          <span className="v-plc" aria-hidden="true">›</span>
        </button>
      );
    }
    // Lines the engine adds itself: allowances, savings plan, other deductions, bonuses.
    const allowance = line.source === "allowance" ? salary.allowances.find((a) => a.allowance.name === line.label && a.allowance.payslipCutoff === cutoff)?.allowance : undefined;
    const note = allowance ? (allowance.frequency === "yearly" ? "once a year · from Recurring allowances" : "every month · from Recurring allowances") : line.source === "de_minimis" ? "tax-free · from Bonuses" : line.source === "bonus_free" ? "non-taxable · from Bonuses" : line.source === "bonus" ? (line.taxablePart ? <><span className="amt">{fmt(line.taxablePart)}</span> taxable (over the ₱90,000 cap) · tax is in Income tax</> : "tax-free within the ₱90,000 cap · from Bonuses") : line.source === "savings_plan" ? "payroll savings plan" : line.source === "extra" ? "added for this month" : line.source === "year_tax" ? "from the year's payslips" : "your payroll setting";
    if (line.source === "year_tax") return <div key={`auto-${i}`} className="v-plr">{head(note)}{amountText}</div>;
    return (
      <button key={`auto-${i}`} type="button" className="v-plr v-plt" onClick={() => setEditing({ allowanceId: allowance?.id, label: line.label, note: typeof note === "string" ? note : "from Bonuses", amount: (Number(line.amount) / 100).toFixed(2), canReset: false, canMove: !!allowance, custom: false, edited: !!line.edited, editedFrom: line.editedFrom, source: line.source, monthOnly: true })} aria-label={`Change ${line.label}`}>
        {head(note)}
        {amountText}
        <span className="v-plc" aria-hidden="true">›</span>
      </button>
    );
  };

  // An added line keeps its side and tax choice when its amount changes.
  const extraOf = (label: string) => {
    const e = monthEdits.find((x) => x.source === "extra" && x.cutoff === cutoff && x.label === label);
    return { kind: e?.kind ?? ("earning" as const), taxable: e?.taxable ?? false };
  };

  const idx = slip.lines.map((_, i) => i);
  const earn = idx.filter((i) => slip.lines[i]!.kind === "earning");
  // Necessary deductions (tax, SSS, PhilHealth, Pag-IBIG, PenBoost) apart from the others (HMO plan, savings plan, your own lines).
  const NECESSARY = new Set(["income_tax", "sss", "philhealth", "pagibig", "penboost"]);
  const ded = idx.filter((i) => slip.lines[i]!.kind === "deduction" && NECESSARY.has(slip.lines[i]!.source));
  const otherDed = idx.filter((i) => slip.lines[i]!.kind === "deduction" && !NECESSARY.has(slip.lines[i]!.source));
  return (
    <details className="v-slip" open>
      <summary className="v-pbsum">
        <span className="v-pill v-ok">{cutoff === "first" ? "1st" : "2nd"}</span>
        <span className="v-grow"><span className="v-lbl" style={{ display: "block" }}>Paid on day {payday}</span><b className="v-disp" style={{ fontSize: 20 }}>{name2}</b></span>
        <span className={`v-pill ${actual ? "v-ok" : ""}`}>{actual ? "Actual" : "Planned"}</span>
        <span className="v-pbtk"><span className="v-lbl" style={{ display: "block" }}>Take-home pay</span><b className="v-num"><Money value={slip.takeHome} /></b></span>
      </summary>
      <div className="v-pl">
        <h3 className="v-pgh">Earnings</h3>
        {earn.map(row)}
        <h3 className="v-pgh">Necessary deductions</h3>
        {ded.map(row)}
        {otherDed.length > 0 ? <h3 className="v-pgh">Other deductions</h3> : null}
        {otherDed.map(row)}
        <div className="v-row" style={{ justifyContent: "flex-end", gap: 10, padding: "14px 0 4px", borderTop: "1px dashed var(--line)" }}>
          <button type="button" className="v-btn" onClick={() => setAdding(true)} aria-label={`Add a line, ${name2}`}>+ Add line</button>
          {actual
            ? <button type="button" className="v-btn v-pri" disabled={!dirty || busy} onClick={onSaveMonth}>Save payslip</button>
            : <SaveMenu disabled={!dirty || busy} cutoffName={name2} monthLabel={monthLabel} onMonth={onSaveMonth} onFrom={onSaveFrom} />}
        </div>
      </div>
      {adding ? <AddLine sub={`${name2} · ${monthLabel}`} onClose={() => setAdding(false)} onAdd={onAdd} /> : null}
      {editing ? (
        <LineModal
          key={editing.key ?? `${editing.source}|${editing.label}`}
          cutoff={cutoff}
          editing={actual ? { ...editing, canMove: false } : editing}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            const e = editing;
            if (e.monthOnly && next.amount !== undefined) {
              const v = parsePesos(next.amount.trim().replace(/^-/, ""));
              if (v !== undefined && next.amount !== e.amount) onMonthLine({ cutoff: e.editedFrom ?? cutoff, source: e.source as EditChange["source"], label: e.label, amount: v, ...(e.source === "extra" ? extraOf(e.label) : {}) });
            }
            if (e.key && next.amount !== undefined) {
              const t = next.amount.trim().replace(/^-/, "");
              if (t === "") { if (!e.custom) onChange(e.key, { amountOverride: null }); }
              else {
                const v = parsePesos(t);
                if (v !== undefined) onChange(e.key, { amountOverride: v });
              }
            }
            if (next.cutoff !== cutoff) {
              if (e.key) onMove(e.key);
              else if (e.allowanceId) onAllowance(e.allowanceId, { cutoff: next.cutoff });
            }
            setEditing(null);
          }}
          onRemove={editing.custom && editing.key && !actual ? () => { onRemove(editing.key!); setEditing(null); } : editing.source === "extra" ? () => { onRemoveEdit("extra", editing.label, editing.editedFrom); setEditing(null); } : undefined}
          onRemoveEdit={editing.edited && editing.source !== "extra" ? () => { onRemoveEdit(editing.source, editing.label, editing.editedFrom); setEditing(null); } : undefined}
        />
      ) : null}
    </details>
  );
}

/** The centred pop-up for one tapped line: its amount, the cutoff it is paid in, and Remove for your own lines. */
function LineModal({ cutoff, editing, onClose, onSave, onRemove, onRemoveEdit }: {
  cutoff: PayCutoff; editing: Editing; onClose: () => void; onSave: (next: { amount?: string; cutoff: PayCutoff }) => void; onRemove?: () => void; onRemoveEdit?: () => void;
}) {
  const [amount, setAmount] = useState(editing.amount ?? "");
  const [where, setWhere] = useState<PayCutoff>(cutoff);
  return (
    <SalaryDialog open title={editing.label} sub={editing.note} onClose={onClose}>
      {editing.amount !== null ? (
        <label className="v-field">
          <span className="v-flab">Amount (₱)</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" style={{ textAlign: "right" }} aria-label={`${editing.label} amount`} />
        </label>
      ) : null}
      {editing.monthOnly ? <p className="v-xs v-muted" style={{ margin: 0 }}>A changed amount counts for this month only. Save it with Save changes.</p> : null}
      {editing.canReset ? <button type="button" className="v-btn v-sm v-ghost" style={{ alignSelf: "flex-start" }} onClick={() => setAmount("")}>Back to the computed amount</button> : null}
      {editing.canMove ? (
        <div className="v-field">
          <span className="v-flab">Paid in the</span>
          <div className="v-seg v-fit" role="group" aria-label="Cutoff">
            <button type="button" aria-pressed={where === "first"} onClick={() => setWhere("first")}>1st cutoff</button>
            <button type="button" aria-pressed={where === "second"} onClick={() => setWhere("second")}>2nd cutoff</button>
          </div>
          <span className="v-xs v-muted">Moving it changes both payslips.</span>
        </div>
      ) : null}
      {editing.edited && onRemoveEdit ? (
        <div className="v-row" style={{ gap: 8 }}><span className="v-pill v-warn">This month only</span><button type="button" className="v-btn v-sm v-ghost" onClick={onRemoveEdit}>Back to your usual amount</button></div>
      ) : null}
      <div className="v-row" style={{ gap: 10 }}>
        <button type="button" className="v-btn v-pri v-grow" onClick={() => onSave({ amount: editing.amount !== null ? amount : undefined, cutoff: where })}>Save</button>
        {onRemove ? <button type="button" className="v-btn v-redb" onClick={onRemove}>Remove</button> : null}
      </div>
    </SalaryDialog>
  );
}
