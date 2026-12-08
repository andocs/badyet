"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { editInboxItem } from "@/app/(v13)/inbox/actions";
import { splitExpense } from "@/app/(v13)/lending/actions";
import { checkDraft, newDraft as newBill, preview, type BillDraft } from "@/lib/split/draft";
import { manilaFields } from "@/lib/inbox/edit";
import { parsePesos } from "@/lib/domain/money";
import { editLending, loanOfTxn, pesoText, withSource, type Filed } from "@/lib/lending/forms";
import { dueChips, outstandingOf, type Loan } from "@/lib/lending/model";
import { sourceKey } from "@/lib/lending/sources";
import type { IsoDate } from "@/lib/domain/dates";
import type { RefundData } from "@/lib/refunds/data";
import { isRefundRow, needsCategory, NO_PURCHASE, purchaseOptions, refundEffect } from "@/lib/refunds/forms";
import { likelyRefund } from "@/lib/refunds/match";
import { useToast } from "./feedback";
import { CardStack, type StackAccount } from "./kit/card-stack";
import { SlideSwitch } from "./kit/slide-switch";
import { LendFields, newDraft, type LendContext, type LendDraft } from "./lending/fields";
import { Pick } from "./pick";
import { DatePicker } from "./pickers";
import { Band, Chips, DueChips, fromText, SheetHead, SwitchRow, TYPE_ICONS } from "./split/parts";
import { Splitter } from "./split/splitter";

export interface EditableItem {
  id: string;
  who: string;
  /** Centavos; negative = money out. */
  amount: number;
  accountId: string;
  account: string;
  categoryId: string | null;
  occurredAt: string;
  kind: "expense" | "income" | "transfer";
  note: string | null;
  status: "pending" | "confirmed";
  source: string;
  /** For a transfer: the other account of yours, when there is one. */
  peerAccount?: string | null;
  /** "Others": whose account it went to. */
  otherOwner?: string | null;
}

/** What the edit form needs to file an item as a loan or a payback; null before the database has lending. */
export type EditLendingContext = { lend: LendContext; open: Loan[]; loans: Loan[] } | null;

/**
 * Change an Inbox item: its name, amount, direction, account, date and time, note and how it is filed. A move between your accounts keeps
 * its two accounts. A loan or payback keeps its loan in step.
 */
export function InboxEditForm({ t, cards, categories, lending, refunds, today, onSaved, onCancel, onClose }: { t: EditableItem; cards: StackAccount[]; categories: { id: string; name: string }[]; lending: EditLendingContext; refunds: RefundData; today: IsoDate; onSaved: () => void; onCancel: () => void; onClose: () => void }) {
  const when = manilaFields(t.occurredAt);
  const [merchant, setMerchant] = useState(t.kind === "transfer" && /^Transfer (in|out)$/.test(t.who) ? "" : t.who === "Expense" ? "" : t.who);
  const [amount, setAmount] = useState((Math.abs(t.amount) / 100).toFixed(2));
  const [direction, setDirection] = useState<"in" | "out">(t.amount < 0 ? "out" : "in");
  const [accountId, setAccountId] = useState(t.accountId);
  const [categoryId, setCategoryId] = useState(t.categoryId ?? "");
  const [date, setDate] = useState(when.date);
  const [time, setTime] = useState(when.time);
  const [note, setNote] = useState(t.note ?? "");
  const [otherOwner, setOtherOwner] = useState(t.otherOwner ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const toast = useToast();
  const paired = !!t.peerAccount;
  const link = lending && !paired ? loanOfTxn(lending.loans, t.id) : null;
  const wasRefund = isRefundRow(t);
  const [filed, setFiled] = useState<Filed>(link ? (link.role === "lent" ? "loan" : "payback") : wasRefund ? "refund" : "normal");
  const [boughtId, setBoughtId] = useState<string | null>(refunds.links[t.id]?.purchaseId ?? null);
  const [draft, setDraft] = useState<LendDraft | null>(() => (link?.role === "lent" ? { borrower: link.loan.borrower, dueOn: link.loan.dueOn, fromKey: sourceKey(link.loan.from) } : null));
  const [loanId, setLoanId] = useState(link?.role === "payback" ? link.loan.id : "");
  const [restDue, setRestDue] = useState<string | null>(null);
  const [asTransfer, setAsTransfer] = useState(false);
  const [otherAccount, setOtherAccount] = useState("");
  // A transfer taken out of its loan becomes ordinary money again, so it gets a direction and a category.
  const isTransfer = t.kind === "transfer" && !(link && filed === "normal");
  const shownDirection = filed === "loan" ? "out" : filed === "payback" || filed === "refund" ? "in" : isTransfer ? (t.amount < 0 ? "out" : "in") : direction;
  // An item that is already a transfer stays one, so it has no type to choose.
  const typed = !paired && (t.kind !== "transfer" || link !== null);
  const loneTransfer = !paired && t.kind === "transfer" && !link;
  const moving = typed && asTransfer;
  // Money out with no other account of yours on the far side may have gone to someone else.
  const askOwner = !paired && shownDirection === "out" && filed !== "loan";

  // The loans a payback can be for: those still owed, and the one it already belongs to.
  const payable = lending ? [...(link?.role === "payback" && !lending.open.some((l) => l.id === link.loan.id) ? [link.loan] : []), ...lending.open] : [];
  const chosen = payable.find((l) => l.id === loanId) ?? payable[0] ?? null;
  const sameLoan = link?.role === "payback" && chosen?.id === link.loan.id;
  const centavos = parsePesos(amount.trim()) ?? null;
  const owed = chosen ? outstandingOf(chosen) : 0;
  const rest = filed === "payback" && !sameLoan && centavos !== null && centavos < owed ? owed - centavos : 0;
  const nextDue = restDue ?? (lending ? dueChips(lending.lend.today, lending.lend.paydays).find((d) => d.date > lending.lend.today)!.date : "");
  const loanDraft = lending ? (draft ?? newDraft(lending.lend)) : null;

  const back = { accountId, amount: centavos ?? Math.abs(t.amount), at: t.occurredAt, merchant };
  const purchase = refunds.purchases.find((p) => p.id === (boughtId ?? likelyRefund(back, refunds.purchases)?.id ?? NO_PURCHASE)) ?? null;
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
  const refundAsks = filed === "refund" && needsCategory(back.amount, purchase);

  const canSplit = lending !== null && !paired && !link && !isTransfer && !moving && filed === "normal" && shownDirection === "out";
  const [splitOn, setSplitOn] = useState(false);
  const [bill, setBill] = useState<BillDraft>(() => newBill(today));
  const splitting = canSplit && splitOn;

  const save = () =>
    start(async () => {
      setError(null);
      // Checked before anything is saved, so a mistake in the split changes nothing.
      const shares = splitting ? checkDraft(bill, centavos ?? 0, today) : null;
      if (shares && "error" in shares) return setError(shares.error);
      const about = lending && !paired ? editLending(filed, link !== null, loanDraft!, { loanId: chosen?.id ?? "", nextDue: rest > 0 ? nextDue : null }) : undefined;
      const change = {
        id: t.id, merchant, direction: shownDirection, accountId, date, time, note,
        categoryId: moving ? null : filed === "refund" ? (purchase?.categoryId ?? (categoryId || null)) : isTransfer || filed !== "normal" ? undefined : categoryId || null,
        ...(filed === "refund" ? { refund: { as: "refund" as const, purchaseId: purchase?.id ?? null } } : wasRefund ? { refund: { as: "none" as const } } : {}),
        ...(askOwner && otherOwner.trim() !== (t.otherOwner ?? "") ? { otherOwner } : {}),
        ...(about ? { lending: about } : {}),
        ...(moving || (loneTransfer && otherAccount) ? { transferTo: otherAccount || null } : {}),
      };
      // Splitting: the item becomes what you paid, then the shares owed to you come off it.
      const r = await editInboxItem({ ...change, amount: shares ? (shares.paidByYou / 100).toFixed(2) : amount });
      if (r.error) return setError(r.error);
      if (shares && shares.rows.length > 0) {
        const done = await splitExpense({ txnId: t.id, rows: shares.rows, dueOn: shares.dueOn });
        if (done.error) {
          await editInboxItem({ ...change, amount });
          return setError(done.error);
        }
      }
      toast("Changes saved");
      onSaved();
    });

  const type = moving ? "transfer" : filed === "refund" || filed === "payback" ? filed : "normal";
  const setType = (v: string) => {
    setAsTransfer(v === "transfer");
    setFiled(v === "refund" || v === "payback" ? v : "normal");
  };

  const line = () => {
    const value = pesoText(centavos ?? 0);
    if (moving || (isTransfer && filed !== "loan")) return "A transfer: not counted as spending";
    if (filed === "refund") return `Goes back to ${categoryNames.get(purchase?.categoryId ?? categoryId) ?? "the category you pick"}`;
    if (filed === "payback") return chosen ? `Comes off what ${chosen.borrower} owes` : "";
    if (filed === "loan") return <><b>{value}</b> lent to {loanDraft?.borrower.trim() || "someone"}</>;
    if (splitting) {
      const s = preview(bill, centavos ?? 0);
      return <><b>{pesoText(s.spending)}</b> to your spending{s.owed ? <> · <b>{pesoText(s.owed)}</b> owed to you</> : null}</>;
    }
    return <><b>{value}</b> {shownDirection === "out" ? "to" : "income in"} {categoryNames.get(categoryId) ?? "no category"}</>;
  };

  const otherStack = (label: string) => (
    <CardStack label={label} noneLabel="Only this side" value={otherAccount} onChange={setOtherAccount} accounts={cards.filter((a) => a.id !== accountId)} />
  );

  return (
    <>
      <div className="v-qbody">
        <SheetHead id="dt" icon="✎" color="#4A5568" title="Edit item" sub={`${t.status === "pending" ? "Pending" : "Confirmed"} · ${fromText(t.source)}`} onClose={onClose} />
        <fieldset disabled={busy} style={{ display: "contents" }}>
          <Band label="Amount (₱)" value={amount} onChange={setAmount} sub={t.status === "pending" ? "Pending" : "Confirmed"} />
          {typed ? (
            <SlideSwitch
              label="Type"
              value={type}
              onChange={setType}
              options={[
                { value: "normal", label: shownDirection === "in" && type === "normal" ? "Income" : "Spend", icon: TYPE_ICONS.spend },
                { value: "transfer", label: "Transfer", icon: TYPE_ICONS.transfer },
                ...(refunds.ready ? [{ value: "refund", label: "Refund", icon: TYPE_ICONS.refund }] : []),
                ...(payable.length > 0 ? [{ value: "payback", label: "Payback", icon: TYPE_ICONS.payback }] : []),
              ]}
            />
          ) : null}
          <label className="v-field"><span className="v-flab">Name (who it was with)</span><input value={merchant} maxLength={80} onChange={(e) => setMerchant(e.target.value)} /></label>
          {isTransfer || filed !== "normal" ? null : (
            <div className="v-field">
              <span className="v-flab">Money</span>
              <Chips label="Direction" value={direction} onPick={(v) => setDirection(v as "in" | "out")} options={[{ value: "out", label: "Went out" }, { value: "in", label: "Came in" }]} />
            </div>
          )}
          {paired ? (
            <p className="v-xs v-muted" style={{ margin: 0 }}>A move between your accounts keeps both sides, so the amount, time and note change on both.</p>
          ) : (
            <CardStack label="Account" value={accountId} onChange={setAccountId} accounts={cards} />
          )}
          {loneTransfer || moving ? otherStack("Other account") : null}
          {typed && type === "normal" && shownDirection === "out" && lending ? (
            <div className="v-field">
              <span className="v-flab">Filed as</span>
              <Chips label="Filed as" value={filed} onPick={(v) => setFiled(v as Filed)} options={[{ value: "normal", label: "Spending" }, { value: "loan", label: "Lending" }]} />
            </div>
          ) : null}
          {link ? (
            <p className="v-xs v-muted" style={{ margin: 0 }}>
              {filed === "normal" ? (link.role === "lent" ? "Saving removes this loan. One that has paybacks has to be removed under Debts, Lending. " : "Saving removes this payback, so the money is owed again. ") : "This is part of a loan: a new amount or date changes the loan too. "}
              <Link href="/lending">Open Lending</Link>
            </p>
          ) : null}
          {lending && filed === "loan" ? <LendFields ctx={link?.role === "lent" ? { ...lending.lend, sources: withSource(lending.lend.sources, link.loan.from) } : lending.lend} draft={loanDraft!} onChange={setDraft} amount={centavos} minDue={date} /> : null}
          {lending && filed === "payback" && chosen ? (
            <>
              <div className="v-field"><span className="v-flab">Whose payback?</span><Pick label="Whose payback?" value={chosen.id} onChange={setLoanId} options={payable.map((l) => ({ value: l.id, label: outstandingOf(l) > 0 ? `${l.borrower} · ${pesoText(outstandingOf(l))} still owed` : `${l.borrower} · paid` }))} /></div>
              {rest > 0 ? <DueChips label="When will the rest come?" value={nextDue} today={lending.lend.today} paydays={lending.lend.paydays} onChange={setRestDue} /> : null}
            </>
          ) : null}
          {filed === "refund" ? (
            <>
              <div className="v-field"><span className="v-flab">Which purchase is it for?</span><Pick label="Which purchase is it for?" value={purchase?.id ?? NO_PURCHASE} onChange={setBoughtId} options={purchaseOptions(back, refunds, categoryNames, today, purchase).map((o) => ({ value: o.key, label: o.label }))} /></div>
              {refundAsks ? <div className="v-field"><span className="v-flab">{purchase ? "Category the purchase counts in" : "Money goes back to"}</span><Pick label="Category" value={categoryId || null} placeholder="Pick a category" onChange={setCategoryId} options={categories.filter((c) => c.name !== "Credit card payment").map((c) => ({ value: c.id, label: c.name }))} /></div> : null}
              <div className="v-okb">{refundEffect(back.amount, purchase, categoryNames.get(purchase?.categoryId ?? categoryId) ?? null)}</div>
            </>
          ) : null}
          {isTransfer || moving || filed !== "normal" ? null : (
            <div className="v-field">
              <span className="v-flab">Category</span>
              <Pick label="Category" value={categoryId} placeholder="No category" options={[{ value: "", label: "No category" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} onChange={setCategoryId} />
            </div>
          )}
          {canSplit ? (
            <>
              <SwitchRow title="Split this bill" hint="Only your share counts as spending" on={splitOn} onToggle={() => setSplitOn(!splitOn)} />
              {splitOn ? <Splitter draft={bill} onChange={setBill} total={centavos !== null && centavos > 0 ? centavos : null} onUseTotal={(c) => setAmount((c / 100).toFixed(2))} pastPeople={lending.lend.people} today={today} paydays={lending.lend.paydays} /> : null}
            </>
          ) : null}
          {askOwner ? <label className="v-field"><span className="v-flab">Others: whose account did it go to? (optional)</span><input value={otherOwner} maxLength={80} placeholder="Only for someone else's account" onChange={(e) => setOtherOwner(e.target.value)} /></label> : null}
          <div className="v-grid2">
            <div className="v-field"><span className="v-flab">Date</span><DatePicker label="Date" value={date} onChange={setDate} /></div>
            <label className="v-field"><span className="v-flab">Time (24-hour, Philippine time)</span><input value={time} inputMode="numeric" maxLength={5} placeholder="14:05" onChange={(e) => setTime(e.target.value)} /></label>
          </div>
          <label className="v-field"><span className="v-flab">Note (optional)</span><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
        </fieldset>
      </div>
      <div className="v-qfoot">
        {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
        <div className="v-sm" role="status">{line()}</div>
        <div className="v-row v-wrap" style={{ gap: 10 }}>
          <button type="button" className="v-btn v-pri v-grow" disabled={busy} onClick={save}>{busy ? <><span className="v-spin" aria-hidden="true" />Saving…</> : "Save changes"}</button>
          <button type="button" className="v-btn" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </>
  );
}
