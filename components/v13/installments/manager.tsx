"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { deletePlan, savePlan } from "@/app/(v13)/installments/actions";
import { formatPesos, money } from "@/lib/domain/money";
import type { LoanAccount } from "@/lib/installments/accounts";
import type { PlanRow } from "@/lib/installments/save";
import { blankDraft, dayText, draftInput, draftOf, filterLoans, filterOptions, loanTotals, loanViews, monthText, payoffTimeline, previewDraft, scheduleRows, type LoanDraft, type LoanFilter, type LoanView } from "@/lib/installments/view";
import { useConfirm, useToast } from "../feedback";
import { V13Icon } from "../icons";
import { AmountField } from "../kit/amount-field";
import { CardStack } from "../kit/card-stack";
import { SlideSwitch } from "../kit/slide-switch";
import { Stepper } from "../kit/stepper";
import { Money } from "../money";
import { DatePicker } from "../pickers";
import { HeroAmount } from "@/components/v13/hero-eye";
import { SectionHead } from "../section-head";

const Peso = ({ value }: { value: number }) => <Money value={money(value)} />;
const kindText = (kind: string) => (kind === "loan" ? "Loan" : "Card plan");
const cutoffText = (cutoff: string) => (cutoff === "first" ? "1st cutoff" : "2nd cutoff");

function Ring({ percent, color }: { percent: number; color: string }) {
  const around = 2 * Math.PI * 24;
  return (
    <svg className="v-ring" width="58" height="58" viewBox="0 0 58 58" role="img" aria-label={`${percent} percent paid`}>
      <circle cx="29" cy="29" r="24" fill="none" stroke="var(--soft)" strokeWidth="7" />
      {percent > 0 ? <circle cx="29" cy="29" r="24" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(around * percent) / 100} ${around}`} transform="rotate(-90 29 29)" /> : null}
      <text x="29" y="34" textAnchor="middle">{percent}%</text>
    </svg>
  );
}

type Sheet = { id: string } | { draft: LoanDraft };

export function LoansManager({ plans, accounts, today, missing }: { plans: PlanRow[]; accounts: LoanAccount[]; today: string; missing: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [filter, setFilter] = useState<LoanFilter>("all");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const ask = useConfirm();
  const toast = useToast();

  const open = (next: Sheet) => {
    setError(null);
    setSheet(next);
  };
  const close = () => setSheet(null);
  // The dialog follows the state, so nothing reads it while the page is drawing.
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (sheet && !d.open) d.showModal();
    else if (!sheet && d.open) d.close();
  }, [sheet]);
  const set = (c: Partial<LoanDraft>) => setSheet((s) => (s && "draft" in s ? { draft: { ...s.draft, ...c } } : s));

  const head = (action?: React.ReactNode) => <SectionHead title="Debts" tab="/installments" description="Card plans and loans." action={action} />;
  if (missing) {
    return <>{head()}<section className="v-card"><p className="v-xs v-muted" style={{ margin: 0 }}>Loans need a database update first: apply supabase/migrations/20261210000000_installment_plans.sql, then reload.</p></section></>;
  }

  const list = loanViews(plans, today);
  const totals = loanTotals(list);
  const shown = filterLoans(list, filter);
  const timeline = payoffTimeline(list, today);
  const detail = sheet && "id" in sheet ? list.find((x) => x.plan.id === sheet.id) : undefined;
  const draft = sheet && "draft" in sheet ? sheet.draft : undefined;

  const save = () => {
    if (!draft) return;
    setError(null);
    const input = draftInput(draft);
    if (!input) return setError("Enter the amounts as pesos, like 36,000.");
    start(async () => {
      const r = await savePlan(input);
      if (r.error) setError(r.error);
      else { close(); toast("Loan saved."); }
    });
  };
  const remove = async (x: LoanView) => {
    if (!(await ask({ title: `Delete ${x.plan.name}?`, goes: "The loan and its budget line", stays: "Spending already recorded", confirmLabel: "Delete", danger: true }))) return;
    start(async () => {
      const r = await deletePlan(x.plan.id);
      if (r.error) setError(r.error);
      else { close(); toast("Loan deleted."); }
    });
  };

  const detailView = (x: LoanView) => {
    const account = accounts.find((a) => a.id === x.plan.account_id);
    return (
      <div className="v-qa">
        <div className="v-loanbody">
          <div className="v-grab" aria-hidden="true" />
          <div className="v-row">
            <Ring percent={x.percent} color={x.color} />
            <div className="v-grow">
              <h2 id="loan-dlg">{x.plan.name}</h2>
              <div className="v-xs v-muted">
                {kindText(x.plan.kind)}{x.plan.rate_bp > 0 ? ` · ${x.plan.rate_bp / 100}% a year` : ""} · {account ? `paid from ${account.name}, ` : ""}{cutoffText(x.plan.cutoff)}
              </div>
            </div>
            <button type="button" className="v-iconbtn v-s" onClick={close} aria-label="Close"><V13Icon name="x" /></button>
          </div>
          <div className="v-loanstats">
            <div><small>Paid</small><b><Peso value={x.paidAmount} /></b></div>
            <div><small>Left</small><b><Peso value={x.remainingAmount} /></b></div>
            <div><small>Interest</small><b><Peso value={x.interest} /></b></div>
          </div>
          <h2 className="v-loansub">Schedule</h2>
          <ol className="v-loansched">
            {scheduleRows(x.plan, today).map((r) => (
              <li key={r.seq} className={`v-${r.state}`}>
                <i aria-hidden="true" />
                <div><b>Payment {r.seq}</b><small>{dayText(r.dueOn, today)}{r.state === "upcoming" ? "" : ` · ${r.state}`}</small></div>
                <b><Peso value={r.amount} /></b>
              </li>
            ))}
          </ol>
        </div>
        <div className="v-loanfoot">
          {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
          <div className="v-row">
            <button type="button" className="v-btn v-pri v-grow" disabled={busy} onClick={() => open({ draft: draftOf(x.plan) })}>Edit loan</button>
            <button type="button" className="v-btn" disabled={busy} aria-busy={busy} onClick={() => remove(x)}>{busy ? "Deleting…" : "Delete"}</button>
          </div>
        </div>
      </div>
    );
  };

  const formView = (d: LoanDraft) => {
    const p = previewDraft(d, today);
    return (
      <div className="v-qa" inert={busy}>
        <div className="v-loanbody">
          <div className="v-grab" aria-hidden="true" />
          <div className="v-row v-sp">
            <div><h2 id="loan-dlg">{d.id ? "Edit loan" : "New loan"}</h2><div className="v-xs v-muted">A card plan or a loan you are paying off</div></div>
            <button type="button" className="v-iconbtn v-s" onClick={close} aria-label="Close"><V13Icon name="x" /></button>
          </div>
          <div className="v-hero v-loanband" aria-live="polite">
            <div className="v-lbl">Each month</div>
            <div className="v-disp v-loanfig">{p.ok ? <Peso value={p.summary.payment} /> : "—"}</div>
            <div className="v-xs">
              {p.ok ? <>{d.months} {d.months === 1 ? "payment" : "payments"} · <Peso value={p.summary.interest} /> interest · ends {monthText(p.summary.endsOn)}</> : p.error}
            </div>
          </div>
          <label className="v-field"><span className="v-flab">Name</span><input value={d.name} maxLength={60} placeholder="Phone on bank card" onChange={(e) => set({ name: e.target.value })} autoFocus /></label>
          <SlideSwitch label="Type" value={d.kind} onChange={(v) => set({ kind: v as LoanDraft["kind"] })} options={[{ value: "card", label: "Card plan" }, { value: "loan", label: "Loan" }]} />
          <div className="v-grid2">
            <AmountField label={d.kind === "loan" ? "Loan amount (₱)" : "Price (₱)"} value={d.price} onChange={(v) => set({ price: v })} />
            <AmountField label="Down payment (optional)" value={d.down} onChange={(v) => set({ down: v })} />
          </div>
          <Stepper label="Monthly payments" value={d.months} min={1} max={600} onChange={(v) => set({ months: v })} />
          <label className="v-field"><span className="v-flab">Interest a year (%)</span><input value={d.rate} inputMode="decimal" onChange={(e) => set({ rate: e.target.value })} /></label>
          <div className="v-grid2">
            <div className="v-field"><span className="v-flab">First payment on</span><DatePicker label="First payment on" value={d.firstDueOn} onChange={(v) => set({ firstDueOn: v })} /></div>
            <div className="v-field"><span className="v-flab">Cutoff</span>
              <SlideSwitch label="Cutoff" value={d.cutoff} onChange={(v) => set({ cutoff: v as LoanDraft["cutoff"] })} options={[{ value: "first", label: "1st cutoff" }, { value: "second", label: "2nd cutoff" }]} />
            </div>
          </div>
          <CardStack
            label="Account (optional)"
            noneLabel="Not tied to an account"
            value={d.accountId}
            onChange={(v) => set({ accountId: v })}
            accounts={accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, color: a.color, balanceText: `${formatPesos(a.balance)}${a.owed ? " owed" : ""}` }))}
          />
          {p.ok ? (
            <dl className="v-loancalc">
              <div><dt>Financed</dt><dd><Peso value={p.summary.financed} /></dd></div>
              <div><dt>Interest</dt><dd><Peso value={p.summary.interest} /></dd></div>
              <div><dt>Total</dt><dd><Peso value={p.summary.total} /></dd></div>
            </dl>
          ) : null}
          <p className="v-xs v-muted" style={{ margin: 0 }}>Saving adds or updates one line in Budget (in a Loans category) for the monthly payment, from the first payment month to the last. A payment counts as paid once its date has passed.</p>
        </div>
        <div className="v-loanfoot">
          {p.ok ? <div className="v-xs v-muted"><b><Peso value={p.summary.payment} /> a month</b> from the {cutoffText(d.cutoff)}.</div> : null}
          {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
          <button type="button" className="v-btn v-pri" disabled={busy} aria-busy={busy} onClick={save}>{busy ? "Saving…" : error ? "Try again" : "Save loan"}</button>
        </div>
      </div>
    );
  };

  return (
    <>
      {head(<button type="button" className="v-btn v-pri" onClick={() => open({ draft: blankDraft(today) })}>+ Add a loan</button>)}
      <section className="v-hero" aria-label="Still to pay">
        <div className="v-lbl">Still to pay</div>
        <HeroAmount>
          <div className="v-big"><Peso value={totals.owed} /></div>
        </HeroAmount>
        <div className="v-row v-wrap" style={{ gap: 8, marginTop: 6 }}>
          <span className="v-pill"><Peso value={totals.monthly} /> a month</span>
          <span className="v-pill">{totals.debtFree ? `Debt free by ${monthText(totals.debtFree)}` : "Nothing left to pay"}</span>
          <span className="v-pill"><Peso value={totals.paid} /> paid so far</span>
        </div>
      </section>

      <div className="v-row">
        <div className="v-loanfilter"><SlideSwitch label="Show" value={filter} onChange={(v) => setFilter(v as LoanFilter)} options={filterOptions(list)} /></div>
      </div>

      {plans.length === 0 ? <div className="v-note">No loans yet. Add a card plan or a loan and it appears in your budget as its own line.</div> : shown.length === 0 ? <div className="v-note">Nothing here.</div> : null}
      {shown.length > 0 ? (
        <div className="v-loangrid">
          {shown.map((x) => (
            <button key={x.plan.id} type="button" className="v-card v-loancard" onClick={() => open({ id: x.plan.id })}>
              <span className="v-row">
                <Ring percent={x.percent} color={x.color} />
                <span className="v-grow">
                  <b className="v-disp v-loanname">{x.plan.name}</b>
                  <span className="v-xs v-muted">{kindText(x.plan.kind)} · {x.paid} of {x.count} paid</span>
                </span>
                <span className="v-loanright"><b><Peso value={x.payment} /></b><span className="v-xs v-muted">a month</span></span>
              </span>
              <span className="v-row v-sp v-wrap">
                {x.nextDue ? <span className="v-pill v-warn">Next {dayText(x.nextDue, today)}</span> : <span className="v-pill v-ok">Finished {monthText(x.endsOn)}</span>}
                <span><b><Peso value={x.remainingAmount} /></b> <span className="v-muted">left</span></span>
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {timeline ? (
        <section className="v-card v-stack" style={{ gap: 8 }}>
          <h2 className="v-loansub">When each one ends</h2>
          {timeline.rows.map((r) => (
            <div key={r.id} className="v-loantl">
              <b>{r.name}</b>
              <div aria-hidden="true"><i style={{ width: `${r.fraction * 100}%`, background: r.color }} /></div>
              <span className="v-muted">{monthText(r.endsOn)}</span>
            </div>
          ))}
          <div className="v-row v-sp v-xs v-muted"><span>Today</span><span>{timeline.endYear}</span></div>
        </section>
      ) : null}

      <dialog ref={dialog} className="v-dlg v-loandlg" aria-labelledby="loan-dlg" onClose={() => setSheet(null)} onClick={(e) => e.target === dialog.current && close()}>
        {draft ? formView(draft) : detail ? detailView(detail) : null}
      </dialog>
    </>
  );
}
