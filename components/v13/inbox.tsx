"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { confirmAsRefund, confirmTransaction, ignoreTransaction, notARefund, splitPair } from "@/app/(v13)/inbox/actions";
import { blockedWords, confirmWords, type Filing } from "@/lib/inbox/activity";
import { canSplit, mergeTransfers } from "@/lib/inbox/transfer-rows";
import { InboxActivity, type Activity } from "./inbox-activity";
import { useConfirm, useToast } from "./feedback";
import type { RefundData } from "@/lib/refunds/data";
import { AUTO_NOTE, isRefundRow, needsCategory, NO_PURCHASE, purchaseOptions, refundEffect, refundFor, refundLabel } from "@/lib/refunds/forms";
import { likelyRefund, type RefundItem } from "@/lib/refunds/match";
import { confirmToOthers, lendMoney, paybackLoan } from "@/app/(v13)/lending/actions";
import { paybackEffect, pesoText } from "@/lib/lending/forms";
import { dueChips, outstandingOf, type Loan } from "@/lib/lending/model";
import { NO_SOURCE, sourceOfKey } from "@/lib/lending/sources";
import type { OtherWhat } from "@/lib/lending/write";
import { LendFields, newDraft, SourceSelect, type LendContext, type LendDraft } from "./lending/fields";
import type { IsoDate } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import { relativeDay, timeLabel, shortDate } from "@/lib/now/format";
import { manilaDate } from "@/lib/now/summary";
import { HeldCaptureCard, type HeldCapture } from "./held-capture-card";
import { InboxEditForm } from "./inbox-edit";
import { V13Icon } from "./icons";
import { CardStack, type StackAccount } from "./kit/card-stack";
import { SlideSwitch } from "./kit/slide-switch";
import { Money } from "./money";
import { Pick } from "./pick";
import { Band, Chips, DueChips, fromText, SwitchRow, TYPE_ICONS } from "./split/parts";

export interface InboxTxn {
  id: string;
  who: string;
  /** Centavos; negative = money out. */
  amount: number;
  account: string;
  accountId: string;
  /** For a transfer: the other account. */
  peerAccount: string | null;
  occurredAt: string;
  source: string;
  kind: "expense" | "income" | "transfer";
  status: "pending" | "confirmed";
  categoryId: string | null;
  categoryName: string | null;
  /** For a transfer: the other side's item. */
  peerId: string | null;
  /** Where a suggested category came from. */
  guess: "rule" | "history" | null;
  dedupe: string | null;
  note: string | null;
  /** ISO time until which this looks like one side of a transfer still waiting for its other side; null = no wait. */
  holdUntil: string | null;
  /** "Lent to Sam" or "Paid back by Sam" when it belongs to a loan. */
  loanTag: string | null;
  /** "Others": whose account the money went to (a capture rule may have filled it in). */
  otherOwner: string | null;
}

interface Category { id: string; name: string }

/** How a waiting item is being filed. "loan" is Lending for money out and Payback for money in. */
type Type = "normal" | "transfer" | "refund" | "loan";

const when = (iso: string, today: IsoDate) => `${relativeDay(manilaDate(iso), today)} ${timeLabel(iso)}`;

/**
 * Inbox. Phones show one list at a time (All activity or To check); desktop shows To check as wide cards with All activity beside it.
 * Nothing moves a balance until it is confirmed, and "Not mine" ignores a row for good.
 */
export function InboxView({ txns, activity, categories, held, accounts, cards, today, bills, lending, refunds }: { txns: InboxTxn[]; activity: Activity;categories: Category[]; held: HeldCapture[]; accounts: { id: string; name: string }[]; cards: StackAccount[]; today: IsoDate; bills: { id: string; name: string }[]; lending: { lend: LendContext; open: Loan[]; loans: Loan[] } | null; refunds: RefundData }) {
  // The two sides of a transfer are one card, as they are one row in All activity.
  const pending = mergeTransfers(txns.filter((t) => t.status === "pending")).map((r) => ({ ...r.t, paired: r.into }));
  // Captures no account has claimed sit in the same list, among the others by time.
  const toCheck = [
    ...pending.map((t) => ({ at: Date.parse(t.occurredAt), t, h: null as HeldCapture | null })),
    ...held.map((h) => ({ at: Date.parse(h.postTime), t: null as (InboxTxn & { paired: InboxTxn | null }) | null, h })),
  ].sort((a, b) => b.at - a.at);
  const waiting = toCheck.length;
  const [view, setView] = useState<"a" | "p">("a");
  const [openId, setOpenId] = useState<string | null>(null);
  const [picks, setPicks] = useState<Record<string, string | null>>({});
  const [rules, setRules] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [billPicks, setBillPicks] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Rows being saved stay where they are, dimmed, until the server answers.
  const [busy, setBusy] = useState<Record<string, "confirm" | "ignore" | undefined>>({});
  const [, startTransition] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  // The clock, so a transfer wait ends on screen without a reload. Until it first ticks, the server's view of the wait stands.
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 15_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, []);
  // A transfer is a type, not a category: a move between your own accounts.
  const [asT, setAsT] = useState<Record<string, boolean>>({});
  // With Transfer picked: the account on the other side, when only this side sent a message.
  const [others, setOthers] = useState<Record<string, string>>({});
  const holding = (t: InboxTxn) => t.holdUntil !== null && Date.parse(t.holdUntil) > nowMs;

  // Lending: money out can be "Lending", money in can be a "Payback", and a transfer can go to "Others".
  const [loanMode, setLoanMode] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, LendDraft>>({});
  const [paying, setPaying] = useState<Record<string, string>>({});
  const [rest, setRest] = useState<Record<string, string>>({});
  const [owners, setOwners] = useState<Record<string, string>>({});
  const [whats, setWhats] = useState<Record<string, OtherWhat>>({});
  // A capture rule that sends money to someone else has already picked Transfer and Others.
  const presetOthers = (t: InboxTxn) => t.status === "pending" && t.amount < 0 && t.otherOwner !== null && t.peerAccount === null;
  const isAsT = (t: InboxTxn) => !loanMode[t.id] && (t.id in asT ? asT[t.id]! : presetOthers(t));
  const otherOf = (t: InboxTxn) => (t.id in others ? others[t.id]! : presetOthers(t) ? "others" : "");
  const lendingIt = (t: InboxTxn) => lending !== null && loanMode[t.id] === true && t.amount < 0;
  const openLoans = lending?.open ?? [];
  const payingBack = (t: InboxTxn) => lending !== null && loanMode[t.id] === true && t.amount > 0 && openLoans.length > 0;
  const toOthers = (t: InboxTxn) => lending !== null && isAsT(t) && t.amount < 0 && otherOf(t) === "others";
  const draftOf = (t: InboxTxn): LendDraft => drafts[t.id] ?? newDraft(lending!.lend);
  const ownerOf = (t: InboxTxn) => owners[t.id] ?? t.otherOwner ?? "";
  const loanFor = (t: InboxTxn) => openLoans.find((l) => l.id === paying[t.id]) ?? openLoans.find((l) => outstandingOf(l) === t.amount) ?? openLoans.find((l) => outstandingOf(l) >= t.amount) ?? openLoans[0]!;
  const restDue = (t: InboxTxn) => rest[t.id] ?? dueChips(lending!.lend.today, lending!.lend.paydays).find((c) => c.date > lending!.lend.today)!.date;

  const open = txns.find((t) => t.id === openId) ?? null;
  // An edit can move the open item out of what the list shows: the sheet then closes.
  useEffect(() => {
    if (openId && !open) dialog.current?.close();
  }, [openId, open]);
  const listed = new Set(activity.ids);
  const rows = mergeTransfers(txns.filter((t) => listed.has(t.id)));
  const pick = (t: InboxTxn) => (t.id in picks ? picks[t.id]! : t.categoryId);
  const ruleOn = (t: InboxTxn) => (t.id in rules ? rules[t.id]! : t.guess === "rule");
  // Refunds: money in can give back a purchase, one still waiting here included.
  const [refundOn, setRefundOn] = useState<Record<string, boolean>>({});
  const [bought, setBought] = useState<Record<string, string>>({});
  const itemOf = (t: InboxTxn): RefundItem => ({ accountId: t.accountId, amount: t.amount, at: t.occurredAt, merchant: t.who });
  const canRefund = (t: InboxTxn) => refunds.ready && t.amount > 0 && t.kind !== "transfer";
  // It opens as a refund when a rule said so, or the same shop charged this account for at least this much.
  const refunding = (t: InboxTxn) => canRefund(t) && !loanMode[t.id] && !asT[t.id] && (t.id in refundOn ? refundOn[t.id]! : isRefundRow(t) || likelyRefund(itemOf(t), refunds.purchases) !== null);
  const purchaseOf = (t: InboxTxn) => {
    const id = t.id in bought ? bought[t.id]! : (likelyRefund(itemOf(t), refunds.purchases)?.id ?? NO_PURCHASE);
    return refunds.purchases.find((p) => p.id === id) ?? null;
  };
  const typeOf = (t: InboxTxn): Type => (loanMode[t.id] ? "loan" : isAsT(t) ? "transfer" : refunding(t) ? "refund" : "normal");
  const setType = (t: InboxTxn, type: Type) => {
    setAsT((m) => ({ ...m, [t.id]: type === "transfer" }));
    setLoanMode((m) => ({ ...m, [t.id]: type === "loan" }));
    setRefundOn((m) => ({ ...m, [t.id]: type === "refund" }));
  };
  // While a transfer-looking item waits for its other side, it can only be filed as a Transfer.
  const canConfirm = (t: InboxTxn) => {
    if (refunding(t)) return !needsCategory(t.amount, purchaseOf(t)) || pick(t) !== null;
    if (lendingIt(t)) return draftOf(t).borrower.trim() !== "" && draftOf(t).dueOn !== "";
    if (payingBack(t)) return t.amount <= outstandingOf(loanFor(t));
    if (toOthers(t)) {
      const what = whats[t.id];
      return ownerOf(t).trim() !== "" && what !== undefined && (what !== "spending" || pick(t) !== null) && (what !== "loan" || draftOf(t).dueOn !== "");
    }
    return t.kind === "transfer" || isAsT(t) || (pick(t) !== null && !holding(t));
  };
  const confirmLabel = (t: InboxTxn) => (refunding(t) ? "Confirm refund" : lendingIt(t) ? "Confirm loan" : payingBack(t) ? "Confirm payback" : t.kind === "transfer" ? "Confirm transfer" : "Confirm");
  /** The save request for whichever way the item is being filed. */
  const saveRequest = (t: InboxTxn): (() => Promise<{ error?: string }>) => {
    const note = notes[t.id] ?? t.note ?? "";
    if (refunding(t)) {
      const purchase = purchaseOf(t);
      const categoryId = purchase?.categoryId ?? (needsCategory(t.amount, purchase) ? pick(t) : null);
      return () => confirmAsRefund({ txnId: t.id, purchaseId: purchase?.id ?? null, categoryId, note });
    }
    if (lendingIt(t)) {
      const d = draftOf(t);
      return () => lendMoney({ txnId: t.id, borrower: d.borrower, dueOn: d.dueOn, from: sourceOfKey(d.fromKey), note });
    }
    if (payingBack(t)) {
      const loan = loanFor(t);
      const nextDue = t.amount < outstandingOf(loan) ? restDue(t) : null;
      return () => paybackLoan({ loanId: loan.id, txnId: t.id, nextDue });
    }
    if (toOthers(t)) {
      const what = whats[t.id]!;
      const d = draftOf(t);
      const categoryId = what === "spending" ? pick(t) : null;
      return () => confirmToOthers({ txnId: t.id, note, owner: ownerOf(t), what, dueOn: d.dueOn, categoryId, from: sourceOfKey(what === "spending" ? NO_SOURCE : d.fromKey) });
    }
    const asTransfer = isAsT(t);
    const categoryId = asTransfer ? null : pick(t);
    const otherAccountId = asTransfer && otherOf(t) !== "others" ? otherOf(t) || null : null;
    return () => confirmTransaction({ id: t.id, categoryId, rule: ruleOn(t), note, billId: billPicks[t.id] || null, asTransfer, otherAccountId });
  };

  const ask = useConfirm();
  const toast = useToast();
  async function split(t: InboxTxn) {
    closeDetail();
    if (!(await ask({ title: "Split into two transactions?", message: "Use this when these are not one move between your accounts. They go back to To check, and count in your balances again once you confirm them.", confirmLabel: "Split" }))) return;
    setError(null);
    startTransition(async () => {
      const r = await splitPair(t.id);
      if (r.error) setError(r.error);
      else toast(r.removed ? "Split. The side the app had added itself is removed; the other is in To check." : "Split. Both are in To check.");
    });
  }

  function openDetail(id: string) {
    setEditing(false);
    setOpenId(id);
    dialog.current?.showModal();
  }
  function closeDetail() {
    dialog.current?.close();
    setEditing(false);
    setOpenId(null);
  }
  /** Confirm or Not mine: the row waits, then a message says what happened. */
  function act(t: InboxTxn, how: "confirm" | "ignore", run: () => Promise<{ error?: string }>, done: string) {
    setError(null);
    closeDetail();
    setBusy((b) => ({ ...b, [t.id]: how }));
    startTransition(async () => {
      let failed: string | undefined;
      try {
        failed = (await run()).error;
      } catch {
        failed = "Could not save that.";
      }
      startTransition(() => setBusy((b) => ({ ...b, [t.id]: undefined })));
      // Some messages say part of it was saved: those are not "still to check".
      if (failed) toast(/^Confirmed|was saved/.test(failed) ? failed : `${failed} ${t.who} is still to check.`, "bad");
      else toast(done);
    });
  }
  const confirm = (t: InboxTxn) => act(t, "confirm", saveRequest(t), `Confirmed ${t.who}`);
  const ignore = (t: InboxTxn) => act(t, "ignore", () => ignoreTransaction(t.id), `${t.who} ignored`);
  const confirmText = (t: InboxTxn) => (busy[t.id] === "confirm" ? <><span className="v-spin" aria-hidden="true" />Confirming…</> : confirmLabel(t));
  const ignoreText = (t: InboxTxn) => (busy[t.id] === "ignore" ? <><span className="v-spin" aria-hidden="true" />Ignoring…</> : "Not mine");

  const spendable = categories.filter((c) => c.name !== "Credit card payment");
  const typeSwitch = (t: InboxTxn) => (
    <SlideSwitch
      label={`Type for ${t.who}`}
      value={typeOf(t)}
      onChange={(v) => setType(t, v as Type)}
      options={[
        { value: "normal", label: t.amount < 0 ? "Spend" : "Income", icon: TYPE_ICONS.spend },
        { value: "transfer", label: "Transfer", icon: TYPE_ICONS.transfer },
        ...(canRefund(t) ? [{ value: "refund", label: "Refund", icon: TYPE_ICONS.refund }] : []),
        ...(lending && (t.amount < 0 || openLoans.length > 0) ? [{ value: "loan", label: t.amount < 0 ? "Lending" : "Payback", icon: TYPE_ICONS.payback }] : []),
      ]}
    />
  );
  /** The type switch and the part below it, which changes with the type. Categories never sit among the types. */
  const filing = (t: InboxTxn) => (
    <>
      {typeSwitch(t)}
      <div key={typeOf(t)} className="v-qpanel">
        {typeOf(t) === "normal" ? (
          <div className="v-field">
            <span className="v-flab">Category</span>
            <Chips label={`Category for ${t.who}`} value={pick(t)} onPick={(v) => setPicks((p) => ({ ...p, [t.id]: v }))} options={categories.map((c) => ({ value: c.id, label: c.name }))} />
          </div>
        ) : null}
        {isAsT(t) ? transferFields(t) : null}
        {refunding(t) ? refundFields(t) : null}
        {lendingIt(t) ? <LendFields ctx={lending!.lend} draft={draftOf(t)} onChange={(d) => setDrafts((x) => ({ ...x, [t.id]: d }))} amount={Math.abs(t.amount)} /> : null}
        {payingBack(t) ? paybackFields(t) : null}
      </div>
    </>
  );
  const transferFields = (t: InboxTxn) => {
    const other = otherOf(t);
    return (
      <>
        <CardStack
          label={t.amount < 0 ? "Other account (the card, for a card payment)" : "Other account (where it came from)"}
          noneLabel="Only this side"
          value={other === "others" ? "" : other}
          onChange={(v) => setOthers((o) => ({ ...o, [t.id]: v }))}
          accounts={cards.filter((a) => a.id !== t.accountId)}
        />
        {lending && t.amount < 0 ? (
          <div className="v-field">
            <span className="v-flab">Or someone else&apos;s account</span>
            <Chips label="Someone else's account" value={other === "others" ? "others" : "no"} onPick={(v) => setOthers((o) => ({ ...o, [t.id]: v === "others" ? "others" : "" }))} options={[{ value: "no", label: "Not this" }, { value: "others", label: "Others (someone else's account)" }]} />
          </div>
        ) : null}
        {other === "others" ? null : <div className="v-xs v-muted">Pick one to add the other side too, if it did not send its own message.</div>}
        {toOthers(t) ? othersFields(t) : null}
      </>
    );
  };
  const refundFields = (t: InboxTxn) => {
    const purchase = purchaseOf(t);
    const names = new Map(categories.map((c) => [c.id, c.name]));
    const asks = needsCategory(t.amount, purchase);
    const categoryName = names.get(purchase?.categoryId ?? pick(t) ?? "") ?? null;
    return (
      <>
        <div className="v-field">
          <span className="v-flab">Which purchase is it for?</span>
          <Pick label="Which purchase is it for?" value={purchase?.id ?? NO_PURCHASE} onChange={(v) => setBought((b) => ({ ...b, [t.id]: v }))} options={purchaseOptions(itemOf(t), refunds, names, today, purchase).map((o) => ({ value: o.key, label: o.label }))} />
        </div>
        {asks ? (
          <div className="v-field">
            <span className="v-flab">{purchase ? "Category the purchase counts in" : "Money goes back to"}</span>
            <Pick label="Category" value={pick(t)} placeholder="Pick a category" onChange={(v) => setPicks((p) => ({ ...p, [t.id]: v }))} options={spendable.map((c) => ({ value: c.id, label: c.name }))} />
          </div>
        ) : null}
        <div className="v-okb">{refundEffect(t.amount, purchase, categoryName)}</div>
      </>
    );
  };
  const othersFields = (t: InboxTxn) => {
    const what = whats[t.id];
    const draft = draftOf(t);
    const setDraft = (d: LendDraft) => setDrafts((x) => ({ ...x, [t.id]: d }));
    const spendName = categories.find((c) => c.id === pick(t))?.name;
    return (
      <>
        <label className="v-field"><span className="v-flab">Whose account is it?</span><input value={ownerOf(t)} maxLength={80} placeholder="Name, bank and last digits" onChange={(e) => setOwners((o) => ({ ...o, [t.id]: e.target.value }))} /></label>
        <div className="v-field">
          <span className="v-flab">What is this money?</span>
          <Chips label="What is this money" value={what ?? null} onPick={(v) => setWhats((w) => ({ ...w, [t.id]: v as OtherWhat }))} options={[{ value: "loan", label: "A loan" }, { value: "spending", label: "Spending" }, { value: "none", label: "Neither" }]} />
        </div>
        {what === "loan" ? <LendFields ctx={lending!.lend} draft={{ ...draft, borrower: ownerOf(t) }} onChange={setDraft} amount={Math.abs(t.amount)} askWho={false} /> : null}
        {what === "spending" ? (
          <div className="v-field">
            <span className="v-flab">Counts against</span>
            <Pick label="Counts against" value={pick(t)} placeholder="Pick a category" onChange={(v) => setPicks((p) => ({ ...p, [t.id]: v }))} options={spendable.map((c) => ({ value: c.id, label: c.name }))} />
            {spendName ? <span className="v-xs" style={{ fontWeight: 500 }}>{pesoText(t.amount)} counts as spending in {spendName}.</span> : null}
          </div>
        ) : null}
        {what === "none" ? <SourceSelect ctx={lending!.lend} value={draft.fromKey} onChange={(fromKey) => setDraft({ ...draft, fromKey })} label="Taken from (optional)" /> : null}
      </>
    );
  };
  const paybackFields = (t: InboxTxn) => {
    const loan = loanFor(t);
    const owed = outstandingOf(loan);
    return (
      <>
        <div className="v-field">
          <span className="v-flab">Whose payback?</span>
          <Pick label="Whose payback?" value={loan.id} onChange={(v) => setPaying((p) => ({ ...p, [t.id]: v }))} options={openLoans.map((l) => ({ value: l.id, label: `${l.borrower} · ${pesoText(outstandingOf(l))} owed, due ${shortDate(l.dueOn)}` }))} />
        </div>
        {t.amount > owed ? (
          <p className="v-flag v-bad" style={{ margin: 0 }}>This is more than {loan.borrower} still owes ({pesoText(owed)}).</p>
        ) : (
          <>
            <dl className="v-kv v-calc">
              <dt>Paid now</dt><dd className="v-num">{pesoText(t.amount)}</dd>
              <dt>Still owed</dt><dd className="v-num">{pesoText(owed - t.amount)}</dd>
            </dl>
            {t.amount < owed ? <DueChips label="When will the rest come?" value={restDue(t)} today={lending!.lend.today} paydays={lending!.lend.paydays} onChange={(v) => setRest((r) => ({ ...r, [t.id]: v }))} /> : null}
            <div className="v-okb">{paybackEffect(loan.from, t.amount, owed, loan.borrower, t.amount < owed ? restDue(t) : null)}</div>
          </>
        )}
      </>
    );
  };
  /** true while the item is being filed as something the category hints do not apply to. */
  const special = (t: InboxTxn) => loanMode[t.id] === true || toOthers(t) || refunding(t);
  const guessLine = (t: InboxTxn) =>
    typeOf(t) !== "normal" ? null : t.guess === "rule" && pick(t) === t.categoryId ? (
      <div className="v-guess v-pos">Auto-picked by your rule: {t.who} is {t.categoryName}</div>
    ) : t.guess === "history" && pick(t) === t.categoryId ? (
      <div className="v-guess v-muted">Best guess from past purchases</div>
    ) : pick(t) === null ? (
      <div className="v-guess v-warnt">No guess yet. Pick one and it will be remembered.</div>
    ) : null;
  const ruleRow = (t: InboxTxn) =>
    typeOf(t) === "normal" ? (
      <SwitchRow title={`Always put ${t.who} here`} hint="Makes a rule from your choice" label={`Always put ${t.who} under this category`} on={ruleOn(t)} onToggle={() => setRules((r) => ({ ...r, [t.id]: !ruleOn(t) }))} />
    ) : null;
  /** The sheet's one button: what confirming will do, or what is still missing. */
  const footLabel = (t: InboxTxn) => {
    if (busy[t.id]) return busy[t.id] === "ignore" ? ignoreText(t) : confirmText(t);
    if (!canConfirm(t)) return blockedWords({ toOthers: toOthers(t), lending: lendingIt(t), payingBack: payingBack(t), noCategory: pick(t) === null });
    const category = (id: string | null) => categories.find((c) => c.id === id)?.name ?? null;
    const into = t.amount < 0 ? (t.peerAccount ?? cards.find((a) => a.id === otherOf(t))?.name ?? null) : t.account;
    const [how, name]: [Filing, string | null] =toOthers(t) ? ["others", ownerOf(t).trim()]
      : t.kind === "transfer" || isAsT(t) ? ["transfer", into]
      : lendingIt(t) ? ["lent", draftOf(t).borrower.trim()]
      : payingBack(t) ? ["payback", loanFor(t).borrower]
      : refunding(t) ? ["refund", category(purchaseOf(t)?.categoryId ?? pick(t))]
      : [t.amount < 0 ? "spend" : "income", category(pick(t))];
    const [before, after] = confirmWords(how, name);
    return <span>{before}<Money value={money(Math.abs(t.amount))} />{after}</span>;
  };
  const avatar = (t: InboxTxn) => (
    <span className="v-av" style={{ background: t.amount > 0 ? "#087A5A" : "#B03030" }} aria-hidden="true">
      {t.who[0]}
    </span>
  );
  const label = (n: number) => `To check${n ? ` (${n})` : ""}`;
  const holdNote = (t: InboxTxn) =>
    holding(t) && !special(t) ? (
      <div className="v-guess v-warnt" role="status">
        May be a transfer: waiting for the other side until {timeLabel(t.holdUntil!)}. Tap Transfer now, or confirm it as {t.amount < 0 ? "spending" : "income"} after that.
      </div>
    ) : null;
  const bandNote = (t: InboxTxn) =>
    t.status === "pending"
      ? "Pending: not counted until you confirm"
      : `Confirmed${isRefundRow(t) ? " · Refund" : t.loanTag ? " · Lending" : t.kind === "transfer" ? " · Transfer" : ""}`;

  return (
    <main className="v-main">
      <div className="v-inbox v-stack" data-view={view}>
        <div>
          <div className="v-row v-sp v-ihead">
            <h1>Inbox</h1>
            <div className="v-seg v-seg-wrap" role="group" aria-label="View">
              <button type="button" aria-pressed={view === "a"} onClick={() => setView("a")}>All activity</button>
              <button type="button" aria-pressed={view === "p"} onClick={() => setView("p")}>{label(waiting)}</button>
            </div>
          </div>
          <div className="v-lbl" style={{ marginTop: 4 }}>Check what came in, then find anything older.</div>
        </div>

        {waiting > 0 ? (
          <div className="v-alert">
            <span>{waiting} waiting for you. Pending spends are not counted until you confirm.</span>
            <button type="button" className="v-btn v-sm v-pri" onClick={() => setView("p")}>Check them</button>
          </div>
        ) : null}
        {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}

        <div className="v-dcols">
          <div className="v-stack v-colL">
            <h2 className="v-wide">To check</h2>
            {waiting === 0 ? (
              <div className="v-card v-empty">
                <div className="v-pip" style={{ margin: "0 auto 10px" }} aria-hidden="true" />
                <h2>All caught up</h2>
                <p className="v-muted" style={{ margin: "4px 0 0" }}>Balances are current as of now.</p>
              </div>
            ) : (
              <div className="v-stack v-pgrid">
                {toCheck.map((entry) => {
                  if (entry.h) return <HeldCaptureCard key={entry.h.hash} h={entry.h} accounts={accounts} categories={categories} today={today} />;
                  const t = entry.t!;
                  return (
                  <article
                    key={t.id}
                    className={`v-card v-itx${busy[t.id] ? " v-busyrow" : ""}`}
                    aria-busy={!!busy[t.id]}
                    onClick={(e) => {
                      if (window.matchMedia("(min-width:960px)").matches && !(e.target as HTMLElement).closest("button")) openDetail(t.id);
                    }}
                  >
                    <div className="v-th">
                      {avatar(t)}
                      <button type="button" className="v-nmb" onClick={() => openDetail(t.id)} aria-label={`Open details for ${t.paired ? `the transfer from ${t.account} to ${t.paired.account}` : t.who}`}>{t.paired ? `${t.account} → ${t.paired.account}` : t.who}</button>
                      {/* Money between your own accounts is neither in nor out. */}
                      <div className={`v-who ${t.amount > 0 && !t.paired ? "v-pos" : ""}`}><Money value={money(t.paired ? Math.abs(t.amount) : t.amount)} signed={!t.paired} /></div>
                    </div>
                    <div className="v-ts">
                      <span className="v-src"><V13Icon name="inbox" className="" /> {t.source}</span>
                      <span className="v-src">{when(t.occurredAt, today)}</span>
                    </div>
                    {t.kind === "transfer" ? (
                      <>
                        <div className="v-inline v-pair">
                          <span className="v-pill">{t.amount < 0 ? t.account : (t.peerAccount ?? "Other account")}</span>
                          <V13Icon name="chev" />
                          <span className="v-pill">{t.amount < 0 ? (t.peerAccount ?? "Other account") : t.account}</span>
                          {t.peerAccount ? <span className="v-pill v-ok">Matched as a transfer</span> : null}
                        </div>
                        <div className="v-wide v-tp"><span className="v-pill">Transfer</span>{t.peerAccount ? <span className="v-pill v-ok">Matched</span> : null}</div>
                      </>
                    ) : (
                      <>
                        <div className="v-inline v-stack" style={{ gap: 10 }}>{openId === t.id ? null : filing(t)}{holdNote(t) ?? guessLine(t)}{ruleRow(t)}</div>
                        <div className="v-wide v-tp">
                          <span className="v-pill">{t.account}</span>
                          <span className={`v-pill ${pick(t) ? "" : "v-warn"}`}>{categories.find((c) => c.id === pick(t))?.name ?? "No category yet"}</span>
                          <span className={`v-pill ${pick(t) ? (t.guess === "rule" ? "v-ok" : "") : "v-warn"}`}>{pick(t) ? (t.guess === "rule" ? "Your rule" : t.guess === "history" ? "Best guess" : "Your pick") : "Pick one"}</span>
                        </div>
                      </>
                    )}
                    <div className="v-ta">
                      <button type="button" className="v-btn v-pri" disabled={!!busy[t.id] || !canConfirm(t)} onClick={() => confirm(t)}>{confirmText(t)}</button>
                      <button type="button" className="v-btn" disabled={!!busy[t.id]} onClick={() => ignore(t)} aria-label={`Ignore ${t.who}`}>{ignoreText(t)}</button>
                    </div>
                  </article>
                  );
                })}
              </div>
            )}
          </div>

          <div className="v-colR">
            <h2 className="v-wide" style={{ marginBottom: 8 }}>All activity</h2>
            <InboxActivity
              activity={activity}
              rows={rows}
              today={today}
              accounts={cards.map((a) => ({ value: a.id, label: a.name, color: a.color }))}
              categories={[...categories.map((c) => ({ value: c.id, label: c.name })), ...(lending ? [{ value: "lending", label: "Lending" }] : []), { value: "transfer", label: "Transfer" }]}
              renderRow={({ t, into }) => (
                <button type="button" className={`v-arow${busy[t.id] ? " v-busyrow" : ""}`} aria-busy={!!busy[t.id]} onClick={() => openDetail(t.id)} aria-label={`${into ? `Transfer from ${t.account} to ${into.account}` : t.who}, ${(into ? Math.abs(t.amount) : t.amount) / 100} pesos${t.status === "pending" ? ", pending" : ""}. Open details`}>
                  {avatar(t)}
                  <span className="v-grow">
                    <b>{into ? `${t.account} → ${into.account}` : t.who}</b>
                    <span className="v-xs v-muted" style={{ display: "block" }}>{refundLabel(t, refunds) ?? t.loanTag ?? (t.otherOwner && t.status === "confirmed" ? `To ${t.otherOwner} (others)` : t.kind === "transfer" ? "Transfer" : (t.categoryName ?? "No category"))}{into ? "" : ` · ${t.account}`}{refunds.refunded.includes(t.id) ? " · refunded" : ""}</span>
                    <span className="v-xs v-muted" style={{ display: "block" }}>{timeLabel(t.occurredAt)}</span>
                    {refunds.links[t.id]?.auto ? <span className="v-pill v-ok">Filed automatically</span> : null}
                  </span>
                  <span className="v-ar">
                    {/* Money moved between your own accounts is neither in nor out. */}
                    {into ? <b><Money value={money(Math.abs(t.amount))} /></b> : <b className={t.amount > 0 ? "v-pos" : ""}><Money value={money(t.amount)} signed /></b>}
                    {busy[t.id] ? <span className="v-pend"><span className="v-spin" aria-hidden="true" />saving</span> : t.status === "pending" ? <span className="v-pend">pending</span> : null}
                  </span>
                  <V13Icon name="chev" />
                </button>
              )}
            />
          </div>
        </div>

        <div className="v-note">
          <b>How it gets here (phone app):</b> the Bad(yet) phone app will read GCash, Maya and BPI notifications, turn them into pending rows and send only the amount, merchant and time. Nothing posts to your balances until you confirm.
        </div>
      </div>

      <dialog ref={dialog} className="v-dlg" aria-labelledby="dt" onClose={() => setOpenId(null)} onClick={(e) => e.target === dialog.current && closeDetail()}>
        {open ? (
          <div className="v-qa v-qq">
            <div className="v-grab" aria-hidden="true" />
            {editing ? (
              <InboxEditForm key={open.id} t={open} cards={cards} categories={categories} lending={lending} refunds={refunds} today={today} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} onClose={closeDetail} />
            ) : (
              <>
                <div className="v-qbody">
                  <div className="v-shh">
                    <span className="v-shic" style={{ background: open.amount > 0 ? "#087A5A" : "#B03030" }} aria-hidden="true">{open.who[0]}</span>
                    <div className="v-grow">
                      <h2 id="dt">{open.who}</h2>
                      <div className="v-xs v-muted">{`${open.account} · ${fromText(open.source)} · ${when(open.occurredAt, today).toLowerCase()}`}</div>
                    </div>
                    <button type="button" className="v-iconbtn v-s" aria-label="Edit" title="Edit" disabled={!!busy[open.id]} onClick={() => setEditing(true)}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4" /></svg>
                    </button>
                    {open.status === "pending" ? (
                      <button type="button" className="v-iconbtn v-s v-notmine" aria-label="Not mine" title="Not mine" disabled={!!busy[open.id]} onClick={() => ignore(open)}>
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.7 5.7l12.6 12.6" /></svg>
                      </button>
                    ) : null}
                    <button type="button" className="v-iconbtn v-s" onClick={closeDetail} aria-label="Close"><V13Icon name="x" /></button>
                  </div>
                  <Band label={open.amount > 0 ? "Money in" : "Money out"} value={<Money value={money(Math.abs(open.amount))} />} sub={bandNote(open)} />
                  <dl className="v-kv v-calc">
                    <dt>Account</dt><dd>{open.account}{open.peerAccount ? ` ↔ ${open.peerAccount}` : ""}</dd>
                    <dt>When</dt><dd>{when(open.occurredAt, today)}</dd>
                    {canSplit(open, txns) ? txns.filter((x) => x.id === open.peerId).map((x) => [open, x].sort((a, b) => a.amount - b.amount).map((side) => (
                      <Fragment key={side.id}><dt>{side.amount < 0 ? "Money out" : "Money in"}</dt><dd>{side.account} · {side.who} · {when(side.occurredAt, today)}</dd></Fragment>
                    ))) : null}
                    <dt>Source</dt><dd>{open.source}</dd>
                    <dt>Category</dt><dd>{open.loanTag ? `Lending · ${open.loanTag}` : open.kind === "transfer" ? "None (transfer)" : (categories.find((c) => c.id === pick(open))?.name ?? "Not set")}</dd>
                    {open.otherOwner ? <><dt>Others</dt><dd>{open.otherOwner}</dd></> : null}
                    <dt>Dedupe ID</dt><dd className="v-num">{open.dedupe ?? "None"}</dd>
                  </dl>
                  {isRefundRow(open) && open.status === "confirmed" ? (
                    <div className="v-stack" style={{ gap: 6 }}>
                      {refundFor(open.id, refunds, today) ? <div className="v-sm">{refundFor(open.id, refunds, today)!.text}</div> : null}
                      {refunds.links[open.id]?.auto ? <div className="v-xs v-muted">{AUTO_NOTE}</div> : null}
                      <div><button type="button" className="v-btn v-sm" onClick={() => { const id = open.id; setError(null); closeDetail(); startTransition(async () => { const r = await notARefund(id); if (r.error) toast(r.error, "bad"); else toast("No longer a refund. It is in To check."); }); }}>Not a refund</button></div>
                    </div>
                  ) : null}
                  <p className="v-xs v-muted" style={{ margin: 0 }}>Only the amount, merchant, time and that ID are kept. The raw notification text is not stored.</p>
                  {open.status === "pending" && open.kind !== "transfer" ? (
                    <>
                      {filing(open)}
                      {holdNote(open) ?? guessLine(open)}
                      {ruleRow(open)}
                      {open.amount < 0 && bills.length > 0 && !special(open) ? (
                        <div className="v-field">
                          <span className="v-flab">Pays a bill</span>
                          <Pick label="Pays a bill" value={billPicks[open.id] ?? ""} onChange={(v) => setBillPicks((b) => ({ ...b, [open.id]: v }))} options={[{ value: "", label: "No, not a bill" }, ...bills.map((b) => ({ value: b.id, label: b.name }))]} />
                        </div>
                      ) : null}
                      <label className="v-field">
                        <span className="v-flab">Note (optional)</span>
                        <input value={notes[open.id] ?? open.note ?? ""} maxLength={200} onChange={(e) => setNotes((n) => ({ ...n, [open.id]: e.target.value }))} />
                      </label>
                    </>
                  ) : null}
                  {canSplit(open, txns) ? (
                    <div className="v-stack" style={{ gap: 6 }}>
                      <div className="v-xs v-muted">Both sides are shown as one transfer. If they are really two different transactions, split them.</div>
                      <div><button type="button" className="v-btn v-sm" onClick={() => void split(open)}>Split into two transactions</button></div>
                    </div>
                  ) : null}
                </div>
                <div className="v-qfoot">
                  {open.status === "pending" ? (
                    <button type="button" className="v-btn v-pri v-confirmbig" disabled={!!busy[open.id] || !canConfirm(open)} onClick={() => confirm(open)}>{footLabel(open)}</button>
                  ) : (
                    <button type="button" className="v-btn v-pri v-confirmbig" onClick={closeDetail}>Done</button>
                  )}
                </div>
              </>
            )}
          </div>
        ) : null}
      </dialog>
    </main>
  );
}
