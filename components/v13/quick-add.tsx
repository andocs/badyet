"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { addExpense, quickAddData, quickRefund } from "@/app/(v13)/actions";
import { moveMoney } from "@/app/(v13)/accounts/actions";
import { paybackLoan } from "@/app/(v13)/lending/actions";
import type { IsoDate } from "@/lib/domain/dates";
import { parsePesos } from "@/lib/domain/money";
import { pesoText } from "@/lib/lending/forms";
import { dueChips } from "@/lib/lending/model";
import { shortDate } from "@/lib/now/format";
import { needsCategory, NO_PURCHASE, purchaseOptions, refundEffect } from "@/lib/refunds/forms";
import { checkDraft, newDraft, preview, type BillDraft } from "@/lib/split/draft";
import { useToast } from "./feedback";
import { V13Icon } from "./icons";
import { CardStack } from "./kit/card-stack";
import { SkeletonRow } from "./kit/skeleton";
import { SlideSwitch } from "./kit/slide-switch";
import { Pick } from "./pick";
import { Band, Chips, DueChips, SheetHead, SwitchRow, TYPE_ICONS } from "./split/parts";
import { Splitter } from "./split/splitter";

export interface QuickAddAccount {
  id: string;
  name: string;
}
export interface QuickAddCategory {
  id: string;
  name: string;
}

const Ctx = createContext<() => void>(() => {});

/** Holds the quick-add sheet for the whole shell. Press N anywhere (outside a text field) to open it. */
export function QuickAddProvider({ accounts, categories, children }: { accounts: QuickAddAccount[]; categories: QuickAddCategory[]; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [round, setRound] = useState(0);
  const open = useCallback(() => {
    if (dialog.current?.open) return;
    setRound((r) => r + 1); // a fresh form each time
    dialog.current?.showModal();
  }, []);
  const close = useCallback(() => dialog.current?.close(), []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== "n" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      open();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <Ctx.Provider value={open}>
      {children}
      <dialog ref={dialog} className="v-dlg" aria-labelledby="qa-title" onClick={(e) => e.target === dialog.current && close()}>
        {round > 0 ? <QuickAddForm key={round} accounts={accounts} categories={categories} onClose={close} /> : null}
      </dialog>
    </Ctx.Provider>
  );
}

type Type = "spend" | "transfer" | "refund" | "payback";
const SAVE: Record<Type, [button: string, done: string]> = { spend: ["Save expense", "Expense saved"], transfer: ["Move money", "Money moved"], refund: ["Save refund", "Refund saved"], payback: ["Save payback", "Payback saved"] };

type Data = Awaited<ReturnType<typeof quickAddData>>;

function QuickAddForm({ accounts, categories, onClose }: { accounts: QuickAddAccount[]; categories: QuickAddCategory[]; onClose: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    quickAddData().then(setData, () => setFailed(true));
  }, []);
  useEffect(load, [load]);

  const [type, setType] = useState<Type>("spend");
  const [amount, setAmount] = useState("");
  const [merchant, setMerchant] = useState("");
  const [account, setAccount] = useState(accounts[0]?.id ?? "");
  const [category, setCategory] = useState("");
  const [splitOn, setSplitOn] = useState(false);
  const [draft, setDraft] = useState<BillDraft>(() => newDraft());
  const [to, setTo] = useState(accounts[1]?.id ?? "");
  const [note, setNote] = useState("");
  const [purchaseId, setPurchaseId] = useState<string | null>(null);
  const [refundCategory, setRefundCategory] = useState("");
  const [loanId, setLoanId] = useState("");
  const [rest, setRest] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [openedAt] = useState(() => new Date().toISOString());
  const toast = useToast();

  const centavos = parsePesos(amount.trim()) ?? null;
  const total = centavos !== null && centavos > 0 ? centavos : null;
  const money = pesoText(total ?? 0);
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? "an account";
  const spendable = categories.filter((c) => c.name !== "Credit card payment");
  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? null;

  // Refund: which purchase it gives money back for.
  const back = { accountId: account, amount: total ?? 1, at: openedAt, merchant: null };
  const refundNames = new Map(categories.map((c) => [c.id, c.name]));
  const options = data ? purchaseOptions(back, data.refunds, refundNames, data.today as IsoDate) : [];
  const chosenId = purchaseId !== null && options.some((o) => o.key === purchaseId) ? purchaseId : (options[0]?.key ?? NO_PURCHASE);
  const purchase = data?.refunds.purchases.find((p) => p.id === chosenId) ?? null;
  const asks = needsCategory(total ?? 0, purchase);
  const goesTo = categoryName(purchase?.categoryId ?? (refundCategory || null));

  // Payback: whose, and when the rest comes.
  const loan = data?.loans.find((l) => l.id === loanId) ?? data?.loans[0] ?? null;
  const still = loan && total !== null ? loan.owed - total : 0;
  const nextDue = rest ?? (data ? dueChips(data.today as IsoDate, data.paydays ?? { first: 15, second: 30 }, 1)[0]!.date : "");

  const split = type === "spend" && splitOn ? preview(draft, total ?? 0) : null;

  const send = async (): Promise<{ error?: string }> => {
    if (total === null) return { error: "Enter an amount above zero, like 250 or 1,250.50." };
    if (type === "spend") {
      if (splitOn) {
        const checked = checkDraft(draft, total);
        if ("error" in checked) return checked;
      }
      const fd = new FormData();
      for (const [k, v] of Object.entries({ amount, merchant, account, category, split: splitOn ? JSON.stringify(draft) : "" })) fd.set(k, v);
      return addExpense({}, fd);
    }
    if (type === "transfer") {
      const fd = new FormData();
      for (const [k, v] of Object.entries({ from: account, to, amount, note })) fd.set(k, v);
      return moveMoney({}, fd);
    }
    if (type === "refund") return quickRefund({ accountId: account, amount, purchaseId: chosenId || null, categoryId: asks ? refundCategory || null : null, merchant: purchase?.merchant ?? null });
    if (!loan) return { error: "No one owes you anything right now." };
    return paybackLoan({ loanId: loan.id, manual: { amount, accountId: account }, nextDue: still > 0 ? nextDue : null });
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      try {
        const r = await send();
        if (r.error) return setError(r.error);
        toast(SAVE[type][1]);
        onClose();
      } catch {
        setError("Could not save that. Try again.");
      }
    });
  };

  const stack = (label: string, value: string, onChange: (v: string) => void) =>
    data ? <CardStack label={label} value={value} onChange={onChange} accounts={data.cards} /> : <SkeletonRow />;

  const line = () => {
    if (type === "transfer") return "A transfer: not counted as spending";
    if (type === "refund") return purchase && purchase.categoryId === null && total === purchase.amount ? "Cancels that purchase out" : `Goes back to ${goesTo ?? "the category you pick"}`;
    if (type === "payback") return loan ? `Comes off what ${loan.borrower} owes` : "No one owes you anything right now.";
    if (split) return <><b>{pesoText(split.spending)}</b> to your spending{split.owed ? <> · <b>{pesoText(split.owed)}</b> owed to you</> : null}</>;
    return <><b>{money}</b> to {categoryName(category) ?? "spending, no category"}</>;
  };

  const from = type === "spend" ? `Comes out of ${nameOf(account)}` : type === "transfer" ? `Moves from ${nameOf(account)} to ${nameOf(to)}` : `Goes into ${nameOf(account)}`;

  return (
    <form onSubmit={save} className="v-qa v-qq" noValidate>
      <div className="v-grab" aria-hidden="true" />
      <div className="v-qbody">
        <SheetHead id="qa-title" icon={<V13Icon name="plus" />} color="#087A5A" title="Quick add" sub="Dated now" onClose={onClose} />
        {accounts.length === 0 ? (
          <p className="v-muted">Add an account first, then you can record spending against it.</p>
        ) : (
          <fieldset disabled={pending} style={{ display: "contents" }}>
            <Band label="Amount (₱)" value={amount} onChange={setAmount} sub={from} autoFocus />
            <SlideSwitch
              label="Type"
              value={type}
              onChange={(v) => { setType(v as Type); setError(null); }}
              options={[{ value: "spend", label: "Spend", icon: TYPE_ICONS.spend }, { value: "transfer", label: "Transfer", icon: TYPE_ICONS.transfer }, { value: "refund", label: "Refund", icon: TYPE_ICONS.refund }, { value: "payback", label: "Payback", icon: TYPE_ICONS.payback }]}
            />
            {failed ? (
              <p className="v-flag v-bad" role="alert">Could not load your accounts. <button type="button" className="v-btn v-sm" onClick={() => { setFailed(false); load(); }}>Try again</button></p>
            ) : null}

            {type === "spend" ? (
              <div className="v-qpanel">
                <label className="v-field">
                  <span className="v-flab">Where</span>
                  <input value={merchant} maxLength={80} autoComplete="off" placeholder="Shop or note" onChange={(e) => setMerchant(e.target.value)} />
                </label>
                {stack("Paid from", account, setAccount)}
                <div className="v-field">
                  <span className="v-flab">Category</span>
                  <Chips label="Category" value={category} onPick={setCategory} options={[{ value: "", label: "No category" }, ...spendable.map((c) => ({ value: c.id, label: c.name }))]} />
                </div>
                <SwitchRow title="Split this bill" hint="Only your share counts as spending" on={splitOn} onToggle={() => setSplitOn(!splitOn)} />
                {splitOn && data ? <Splitter draft={draft} onChange={setDraft} total={total} onUseTotal={(c) => setAmount((c / 100).toFixed(2))} pastPeople={data.people} today={data.today} paydays={data.paydays} /> : null}
              </div>
            ) : null}

            {type === "transfer" ? (
              <div className="v-qpanel">
                {stack("From", account, setAccount)}
                {stack("To", to, setTo)}
                <label className="v-field">
                  <span className="v-flab">Note</span>
                  <input value={note} maxLength={200} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
                </label>
                <div className="v-note2">A transfer is not spending: it moves money, or pays your card.</div>
              </div>
            ) : null}

            {type === "refund" ? (
              <div className="v-qpanel">
                {stack("Back into", account, setAccount)}
                {!data ? null : !data.refunds.ready ? (
                  <div className="v-warnb">Refunds need the latest database update.</div>
                ) : (
                  <>
                    <div className="v-field">
                      <span className="v-flab">Which purchase is it for?</span>
                      <Pick label="Which purchase is it for?" value={chosenId} onChange={setPurchaseId} options={options.map((o) => ({ value: o.key, label: o.label }))} />
                    </div>
                    {asks ? (
                      <div className="v-field">
                        <span className="v-flab">{purchase ? "Category the purchase counts in" : "Money goes back to"}</span>
                        <Chips label="Category" value={refundCategory} onPick={setRefundCategory} options={spendable.map((c) => ({ value: c.id, label: c.name }))} />
                      </div>
                    ) : null}
                    {total !== null && (!asks || goesTo) ? <div className="v-okb">{refundEffect(total, purchase, goesTo)}</div> : null}
                  </>
                )}
              </div>
            ) : null}

            {type === "payback" ? (
              <div className="v-qpanel">
                {stack("Into", account, setAccount)}
                {!data ? null : !loan ? (
                  <div className="v-note2">No one owes you anything right now.</div>
                ) : (
                  <>
                    <div className="v-field">
                      <span className="v-flab">Whose payback?</span>
                      <Pick label="Whose payback?" value={loan.id} onChange={setLoanId} options={data.loans.map((l) => ({ value: l.id, label: `${l.borrower} · ${pesoText(l.owed)} owed, due ${shortDate(l.dueOn)}` }))} />
                    </div>
                    {total !== null && still < 0 ? (
                      <p className="v-flag v-bad">This is more than {loan.borrower} still owes ({pesoText(loan.owed)}).</p>
                    ) : (
                      <dl className="v-kv v-calc">
                        <dt>Paid now</dt><dd className="v-num">{money}</dd>
                        <dt>Still owed</dt><dd className="v-num">{pesoText(loan.owed - (total ?? 0))}</dd>
                      </dl>
                    )}
                    {total !== null && still > 0 ? <DueChips label="When will the rest come?" value={nextDue} onChange={setRest} today={data.today} paydays={data.paydays} /> : null}
                  </>
                )}
              </div>
            ) : null}
          </fieldset>
        )}
      </div>
      {accounts.length > 0 ? (
        <div className="v-qfoot">
          {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
          <div className="v-sm" role="status">{line()}</div>
          <button className="v-btn v-pri" type="submit" disabled={pending}>
            {pending ? <><span className="v-spin" aria-hidden="true" />Saving…</> : SAVE[type][0]}
          </button>
        </div>
      ) : null}
    </form>
  );
}

/** A button that opens the quick-add sheet. */
export function QuickAddButton({ className = "v-btn v-pri", label, children }: { className?: string; label?: string; children: React.ReactNode }) {
  const open = useContext(Ctx);
  return (
    <button type="button" className={className} onClick={open} aria-label={label} aria-haspopup="dialog">
      {children}
    </button>
  );
}
