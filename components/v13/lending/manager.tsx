"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { deleteLoan, lendMoney } from "@/app/(v13)/lending/actions";
import { money, parsePesos, sum } from "@/lib/domain/money";
import { dueBadge, historyRows, loanLine, pesoText } from "@/lib/lending/forms";
import type { PaybackChoice } from "@/lib/lending/load";
import { outstandingOf, postponedTimes, sortLoans, writtenOffOf, type Loan } from "@/lib/lending/model";
import { sourceOfKey } from "@/lib/lending/sources";
import { relativeDay, shortDate } from "@/lib/now/format";
import { manilaDate } from "@/lib/now/summary";
import { useConfirm, useToast } from "../feedback";
import { Money } from "../money";
import { LendFields, newDraft, type LendContext, type LendDraft } from "./fields";
import { LoanActions, type PaybackContext } from "./loan-actions";
import { Pick } from "../pick";
import { DatePicker } from "../pickers";
import { SectionHead } from "../section-head";
import { HeroAmount } from "../hero-eye";
import { V13Icon } from "../icons";
import { SlideSwitch } from "../kit/slide-switch";

/** Money lent by hand: cash, or something already recorded that the app did not file as a loan. */
function LendForm({ ctx, accounts, outgoing, onClose }: { ctx: LendContext; accounts: { id: string; name: string }[]; outgoing: PaybackChoice[]; onClose: () => void }) {
  const [draft, setDraft] = useState<LendDraft>(() => newDraft(ctx));
  const [recorded, setRecorded] = useState("");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [date, setDate] = useState<string>(ctx.today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const toast = useToast();
  const picked = outgoing.find((o) => o.id === recorded);
  const centavos = picked ? -picked.amount : (parsePesos(amount.trim()) ?? null);

  const save = () =>
    start(async () => {
      setError(null);
      const r = await lendMoney({
        borrower: draft.borrower, dueOn: draft.dueOn, from: sourceOfKey(draft.fromKey), note,
        ...(picked ? { txnId: picked.id } : { manual: { amount, accountId: accountId || null, date } }),
      });
      if (r.error) setError(r.error);
      else {
        onClose();
        toast("Loan saved.");
      }
    });

  return (
    <section className="v-card v-stack" style={{ gap: 10 }} aria-label="Lend money" inert={busy}>
      <h2>Lend money</h2>
      {outgoing.length > 0 ? (
        <div className="v-field">
          <span className="v-flab">Is it already recorded?</span>
          <Pick label="Is it already recorded?" value={recorded} onChange={setRecorded} options={[{ value: "", label: "No, add it now" }, ...outgoing.map((o) => ({ value: o.id, label: `${pesoText(o.amount)} from ${o.accountName}${o.merchant ? ` · ${o.merchant}` : ""} · ${relativeDay(manilaDate(o.occurredAt), ctx.today)}` }))]} />
        </div>
      ) : null}
      {picked ? null : (
        <>
          <div className="v-grid2">
            <label className="v-field"><span className="v-flab">Amount (₱)</span><input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} /></label>
            <div className="v-field"><span className="v-flab">Lent on</span><DatePicker label="Lent on" value={date} max={ctx.today} onChange={setDate} /></div>
          </div>
          <div className="v-field">
            <span className="v-flab">Money left from</span>
            <Pick label="Money left from" value={accountId} onChange={setAccountId} options={[...accounts.map((a) => ({ value: a.id, label: a.name })), { value: "", label: "Cash that no account tracks" }]} />
          </div>
        </>
      )}
      <LendFields ctx={ctx} draft={draft} onChange={setDraft} amount={centavos} />
      <label className="v-field"><span className="v-flab">Note (optional)</span><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
      {error ? <p className="v-flag v-bad" role="alert" style={{ margin: 0 }}>{error}</p> : null}
      <div className="v-row v-wrap" style={{ justifyContent: "flex-end", gap: 8 }}>
        <button type="button" className="v-btn v-sm" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="v-btn v-sm v-pri" disabled={busy} aria-busy={busy} onClick={save}>{busy ? "Saving…" : error ? "Try again" : "Save loan"}</button>
      </div>
    </section>
  );
}

type LendFilter = "all" | "late" | "soon" | "paid";
const SOON_DAYS = 14;
const AVATARS = ["#F6C453", "#7FA8FF", "#34D399", "#A78BFA", "#F472B6", "#5EE6B4"];
const daysUntil = (due: string, today: string) => Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);

/** The person's initial in a coloured circle: the same one the mobile app shows. */
function Initial({ name, index, size = 42 }: { name: string; index: number; size?: number }) {
  return <span className="v-lavatar" aria-hidden="true" style={{ width: size, height: size, background: AVATARS[index % AVATARS.length] }}>{(name.trim()[0] ?? "?").toUpperCase()}</span>;
}

/** Lending, laid out like the mobile app: a hero, filters, a card per loan, a timeline, and one pop-up per loan. */
export function LendingManager({ loans, lend, payback, outgoing, ready }: { loans: Loan[]; lend: LendContext; payback: PaybackContext; outgoing: PaybackChoice[]; ready: boolean }) {
  const { open, paid } = sortLoans(loans);
  const [adding, setAdding] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [shownId, setShownId] = useState<string | null>(null);
  const [filter, setFilter] = useState<LendFilter>("all");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const ask = useConfirm();
  const toast = useToast();
  const all = [...open, ...paid];
  const index = (id: string) => all.findIndex((l) => l.id === id);
  const shown = loans.find((l) => l.id === shownId) ?? null;
  const total = sum(open.map(outstandingOf));
  const late = open.filter((l) => dueBadge(l, lend.today).late);
  const soon = open.filter((l) => !dueBadge(l, lend.today).late && daysUntil(l.dueOn, lend.today) <= SOON_DAYS);
  const next = open.find((l) => !dueBadge(l, lend.today).late) ?? null;
  const list = filter === "late" ? late : filter === "soon" ? soon : filter === "paid" ? paid : all;

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (shownId && !d.open) d.showModal();
    if (!shownId && d.open) d.close();
  }, [shownId]);

  const head = (action?: React.ReactNode) => <SectionHead title="Debts" tab="/lending" description="Who owes you, and when." action={action} />;
  if (!ready) {
    return <>{head()}<section className="v-card"><p className="v-xs v-muted" style={{ margin: 0 }}>Lending needs a database update first: apply supabase/migrations/20261230000000_lending.sql, then reload.</p></section></>;
  }

  const show = (id: string) => { setShownId(id); setUpdating(false); setError(null); };
  const close = () => setShownId(null);
  const remove = async (l: Loan) => {
    if (!(await ask({ title: `Remove the loan to ${l.borrower}?`, message: "For a loan entered by mistake.", goes: "The loan and the entries added here", stays: "Entries from your bank, back in the Inbox", confirmLabel: "Remove loan", danger: true }))) return;
    setError(null);
    start(async () => {
      const r = await deleteLoan(l.id);
      if (r.error) setError(r.error);
      else { close(); toast("Loan removed."); }
    });
  };
  const options = [
    { value: "all", label: `All ${all.length}` },
    { value: "late", label: `Late ${late.length}` },
    { value: "soon", label: `Due soon ${soon.length}` },
    { value: "paid", label: `Paid ${paid.length}` },
  ];

  const card = (l: Loan) => {
    const owed = outstandingOf(l);
    const badge = dueBadge(l, lend.today);
    const times = postponedTimes(l);
    return (
      <button key={l.id} type="button" className="v-card v-loancard" onClick={() => show(l.id)}>
        <span className="v-row v-sp" style={{ alignItems: "flex-start" }}>
          <span className="v-row" style={{ gap: 12 }}>
            <Initial name={l.borrower} index={index(l.id)} />
            <span>
              <b className="v-disp v-loanname">{l.borrower}</b>
              <span className="v-xs v-muted" style={{ display: "block" }}>{loanLine(l)}</span>
            </span>
          </span>
          {owed > 0 ? <span className={`v-pill ${badge.late ? "v-warn" : ""}`}>{badge.text}{times > 0 ? ` · postponed ${times === 1 ? "once" : `${times} times`}` : ""}</span> : <span className="v-pill v-ok">{writtenOffOf(l) > 0 ? "Written off" : "Paid"}</span>}
        </span>
        <span className="v-lendfig">
          <span><b className="v-num"><Money value={l.amount} /></b><span className="v-xs v-muted">lent</span></span>
          <i aria-hidden="true" />
          <span style={{ textAlign: "right" }}><b className="v-num"><Money value={money(owed)} /></b><span className="v-xs v-muted">still owed</span></span>
        </span>
      </button>
    );
  };

  const horizon = Math.max(30, ...open.map((l) => daysUntil(l.dueOn, lend.today)));
  const detail = (l: Loan) => {
    const owed = outstandingOf(l);
    const back = money(Math.max(0, l.amount - owed - writtenOffOf(l)));
    return (
      <div className="v-qa">
        <div className="v-loanbody">
          <div className="v-grab" aria-hidden="true" />
          <div className="v-row">
            <Initial name={l.borrower} index={index(l.id)} />
            <div className="v-grow">
              <h2 id="lend-dlg">{l.borrower}</h2>
              <div className="v-xs v-muted">{loanLine(l)}{l.accountName ? ` · from ${l.accountName}` : ""}</div>
            </div>
            <button type="button" className="v-iconbtn v-s" onClick={close} aria-label="Close"><V13Icon name="x" /></button>
          </div>
          <div className="v-loanstats">
            <div><small>Lent</small><b><Money value={l.amount} /></b></div>
            <div><small>Back</small><b><Money value={back} /></b></div>
            <div><small>Left</small><b><Money value={money(owed)} /></b></div>
          </div>
          {l.note ? <div className="v-sm v-muted">{l.note}</div> : null}
          <h2 className="v-loansub">History</h2>
          <ul className="v-loans">
            {historyRows(l).map((h) => (
              <li key={h.key} className="v-loan v-row v-sp">
                <span className="v-sm">{h.text}</span>
                {h.amount === null ? <span className="v-xs v-muted">{h.side}</span> : <b className={`v-num ${h.amount > 0 ? "v-pos" : ""}`}><Money value={money(h.amount)} signed /></b>}
              </li>
            ))}
          </ul>
          {updating && owed > 0 ? <LoanActions loan={l} ctx={payback} onDone={() => setUpdating(false)} /> : null}
        </div>
        <div className="v-loanfoot">
          {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
          <div className="v-row">
            <button type="button" className="v-btn v-pri v-grow" disabled={busy || owed === 0} aria-expanded={updating} onClick={() => setUpdating(!updating)}>Update</button>
            <button type="button" className="v-btn v-redb" disabled={busy} aria-busy={busy} onClick={() => remove(l)}>{busy ? "Removing…" : "Remove"}</button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {head(<button type="button" className="v-btn v-pri" aria-expanded={adding} onClick={() => setAdding(!adding)}>+ Lend money</button>)}
      <section className="v-hero" aria-label="Still owed to you">
        <div className="v-lbl">Still owed to you</div>
        <HeroAmount>
          <div className="v-big"><Money value={total} /></div>
        </HeroAmount>
        <div className="v-row v-wrap" style={{ gap: 8, marginTop: 6 }}>
          <span className="v-pill">{open.length} {open.length === 1 ? "loan" : "loans"}</span>
          {late.length > 0 ? <span className="v-pill">{late.length} late</span> : null}
          {next ? <span className="v-pill">Next back {shortDate(next.dueOn)}</span> : null}
        </div>
      </section>

      {adding ? <LendForm ctx={lend} accounts={payback.accounts} outgoing={outgoing} onClose={() => setAdding(false)} /> : null}

      <div className="v-row">
        <div className="v-loanfilter"><SlideSwitch label="Show" value={filter} onChange={(v) => setFilter(v as LendFilter)} options={options} /></div>
      </div>

      {loans.length === 0 ? <div className="v-note">No loans yet. Use + Lend money for cash, or anything the app did not catch.</div> : list.length === 0 ? <div className="v-note">Nothing here.</div> : null}
      {list.length > 0 ? <div className="v-loangrid">{list.map(card)}</div> : null}

      {open.length > 0 ? (
        <section className="v-card v-stack" style={{ gap: 8 }}>
          <h2 className="v-loansub">When each one comes back</h2>
          {open.map((l) => {
            const d = daysUntil(l.dueOn, lend.today);
            const lateOne = dueBadge(l, lend.today).late;
            return (
              <div key={l.id} className="v-loantl">
                <b>{l.borrower}</b>
                <div aria-hidden="true"><i style={{ width: `${lateOne ? 100 : Math.max(6, 100 - (d / horizon) * 100)}%`, background: lateOne ? "var(--gold)" : "var(--accent)" }} /></div>
                <span className="v-muted">{lateOne ? "Overdue" : shortDate(l.dueOn)}</span>
              </div>
            );
          })}
        </section>
      ) : null}

      <dialog ref={dialog} className="v-dlg v-loandlg" aria-labelledby="lend-dlg" onClose={() => setShownId(null)} onClick={(e) => e.target === dialog.current && close()}>
        {shown ? detail(shown) : null}
      </dialog>
    </>
  );
}
