"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { moveMoney } from "@/app/(v13)/accounts/actions";
import { payArrived } from "@/app/(v13)/actions";
import { settleDay } from "@/app/(v13)/budget/actions";
import { paybackLoan, postponePayback, writeOff } from "@/app/(v13)/lending/actions";
import type { IsoDate } from "@/lib/domain/dates";
import { formatPesos, money, parsePesos } from "@/lib/domain/money";
import { paybackAmount, paybackEffect, paybackInput, pesoText, promptDetail, receivedOptions, writeOffEffect } from "@/lib/lending/forms";
import type { PaybackChoice } from "@/lib/lending/load";
import { dueChips, outstandingOf } from "@/lib/lending/model";
import { dayLabel, relativeDay, timeLabel } from "@/lib/now/format";
import type { ReminderItem } from "@/lib/now/reminder-items";
import { manilaDate } from "@/lib/now/summary";
import { useToast } from "../feedback";
import { V13Icon } from "../icons";
import { CardStack, type StackAccount } from "../kit/card-stack";
import { DateChips } from "../lending/fields";
import { DatePicker } from "../pickers";
import { ReminderIcon, type ReminderIconName } from "./icons";

export interface AnswerContext {
  /** Every account, and the ones you can pay from (no credit cards). */
  accounts: StackAccount[];
  own: StackAccount[];
  payAccountId: string | null;
  /** Money in that no loan uses yet. */
  choices: PaybackChoice[];
  categories: { id: string; name: string }[];
  today: IsoDate;
  paydays: { first: number; second: number };
}

type Step = "ask" | "acct" | "part" | "date" | "cat";
type Round = { label: string; icon: ReminderIconName; disabled?: boolean } & ({ onClick: () => void; href?: never } | { href: string; onClick?: never });

/** Round icon answers; the likely one comes first and is filled. */
function Rounds({ answers }: { answers: Round[] }) {
  return (
    <div className="v-rounds">
      {answers.map((a, i) => {
        const inside = <><span><ReminderIcon name={a.icon} /></span>{a.label}</>;
        const cls = i === 0 ? "v-main-answer" : undefined;
        return a.href !== undefined
          ? <Link key={a.label} className={cls} href={a.href}>{inside}</Link>
          : <button key={a.label} type="button" className={cls} disabled={a.disabled} onClick={a.onClick}>{inside}</button>;
      })}
    </div>
  );
}

/** One reminder answered in two steps: the question, then what that answer needs. */
export function AnswerSheet({ item, ctx, onSnooze, onClose, onBusy }: { item: ReminderItem; ctx: AnswerContext; onSnooze: (until?: string) => void; onClose: () => void; onBusy: (busy: boolean) => void }) {
  const ask = item.ask;
  const { today } = ctx;
  const loan = ask.type === "payback" ? ask.loan : null;
  const owed = loan ? outstandingOf(loan) : money(0);
  const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
  const preferred = ask.type === "payday" ? ask.accountId : ctx.payAccountId;

  const [step, setStep] = useState<Step>("ask");
  const [account, setAccount] = useState(() => (ctx.own.find((a) => a.id === preferred) ?? ctx.own[0])?.id ?? "");
  const [received, setReceived] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState<string>(() => (loan ? dueChips(today, ctx.paydays).find((c) => c.date > today)!.date : tomorrow));
  const [note, setNote] = useState("");
  const [category, setCategory] = useState("");
  const [noteOn, setNoteOn] = useState(ctx.accounts[0]?.id ?? "");
  const [dayAt, setDayAt] = useState(0);
  const [usedExcess, setUsedExcess] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const toast = useToast();
  useEffect(() => onBusy(busy), [busy, onBusy]);

  const go = (to: Step, startAmount = "") => { setStep(to); setReceived(""); setAmount(startAmount); setError(null); };
  const run = (save: () => Promise<{ error?: string }>, done: string, then: () => void = onClose) =>
    start(async () => {
      setError(null);
      const r = await save();
      if (r.error) setError(r.error);
      else { toast(done); then(); }
    });

  const primary = (label: string, onClick: () => void) => (
    <button type="button" className="v-btn v-pri v-wide" disabled={busy} aria-busy={busy} onClick={onClick}>{busy ? <><span className="v-spin" aria-hidden="true" /> Saving…</> : label}</button>
  );
  const amountField = (label: string) => (
    <label className="v-field"><span className="v-flab">{label}</span><input inputMode="decimal" value={amount} placeholder="0.00" onChange={(e) => setAmount(e.target.value)} /></label>
  );
  const question = (text: React.ReactNode) => <div className="v-remq">{text}</div>;
  const fromStack = (label: string) =>
    ctx.own.length > 0 ? <CardStack label={label} value={account} onChange={setAccount} accounts={ctx.own} /> : <p className="v-sm v-muted">Add an account under Accounts first.</p>;

  let body: React.ReactNode = null;

  if (ask.type === "payday") {
    const bonus = ask.bonuses.length > 0;
    const full = (ask.amount / 100).toFixed(2);
    const save = (value: string) => run(() => payArrived({ accountId: account, amount: value }), "Pay added.");
    if (step === "ask") {
      body = (
        <>
          {question("Did the pay arrive?")}
          <Rounds answers={[
            ...(bonus ? [{ label: "Yes", icon: "ok" as const, onClick: () => go("part") }] : [
              { label: "Yes, all of it", icon: "ok" as const, onClick: () => go("acct") },
              { label: "Other amount", icon: "edit" as const, onClick: () => go("part", full) },
            ]),
            { label: "Not yet", icon: "later", onClick: () => onSnooze() },
          ]} />
        </>
      );
    } else {
      body = (
        <>
          {question(step === "part" ? "How much, and which account?" : "Where did it arrive?")}
          {step === "part" && bonus ? <p className="v-sm v-remnote">This pay includes <b>{ask.bonuses.join(", ")}</b>. Type the actual take-home from your payslip.</p> : null}
          {step === "part" ? amountField("Take-home (₱)") : null}
          {fromStack("Went into")}
          <p className="v-xs v-muted v-remnote">The account is remembered for the next payday.</p>
          {primary("Add the pay", () => save(step === "part" ? amount : full))}
        </>
      );
    }
  } else if (ask.type === "payback" && loan) {
    const whole = step === "acct";
    const options = step === "acct" || step === "part" ? receivedOptions(ctx.choices, ctx.accounts, owed, whole, today) : [];
    const key = options.some((o) => o.key === received) ? received : (options[0]?.key ?? "cash");
    const cards: StackAccount[] = options.map((o) => {
      if (o.key === "cash") return { id: o.key, name: "Cash", kind: "No account tracks it", color: "#4A5568", balanceText: "" };
      if (o.key.startsWith("acct:")) return { ...ctx.accounts.find((a) => `acct:${a.id}` === o.key)!, id: o.key };
      const c = ctx.choices.find((x) => `txn:${x.id}` === o.key)!;
      return { id: o.key, name: `In the Inbox: ${c.accountName}`, kind: `${relativeDay(manilaDate(c.occurredAt), today)} ${timeLabel(c.occurredAt)}`, color: "#2F5BD7", balanceText: pesoText(c.amount) };
    });
    const part = step === "part" ? paybackAmount(ctx.choices, key, amount) : null;
    const arrived = (
      <>
        <CardStack label="Where did it arrive?" value={key} onChange={setReceived} accounts={cards} />
        {options.some((o) => o.key.startsWith("txn:")) ? <p className="v-xs v-muted v-remnote">Picking the Inbox item stops it being counted twice, or as income.</p> : null}
      </>
    );
    const save = () => run(() => paybackLoan(paybackInput(loan.id, key, whole ? (owed / 100).toFixed(2) : amount, !whole && part !== null && part < owed ? date : null)), "Loan updated.");
    if (step === "ask") {
      body = (
        <>
          {question("How did it go?")}
          <Rounds answers={[
            { label: "Paid in full", icon: "ok", onClick: () => go("acct") },
            { label: "Part of it", icon: "part", onClick: () => go("part") },
            { label: "Later", icon: "later", onClick: () => go("date") },
            { label: "Write off", icon: "no", onClick: () => go("cat") },
          ]} />
          <p className="v-xs v-muted v-remnote"><span className="amt">{promptDetail(loan)}</span></p>
        </>
      );
    } else if (step === "acct") {
      body = (
        <>
          {arrived}
          <p className="v-sm v-remnote"><span className="amt">{paybackEffect(loan.from, owed, owed, loan.borrower, null)}</span></p>
          {primary("Save as paid", save)}
        </>
      );
    } else if (step === "part") {
      body = (
        <>
          {question("How much, and which account?")}
          {key.startsWith("txn:") ? null : amountField("Amount received (₱)")}
          {arrived}
          <div className="v-field">
            <span className="v-flab">When will the rest come?</span>
            <DatePicker label="When the rest will come" value={date} min={today} onChange={setDate} />
          </div>
          {part !== null && part <= owed ? <p className="v-sm v-remnote"><span className="amt">{paybackEffect(loan.from, part, owed, loan.borrower, date)}</span></p> : null}
          {primary("Save", save)}
        </>
      );
    } else if (step === "date") {
      body = (
        <>
          {question(`When will ${loan.borrower} pay you now?`)}
          <DatePicker label="New expected date" value={date} min={today} onChange={setDate} />
          <DateChips ctx={ctx} value={date} onPick={setDate} weeks={1} />
          <label className="v-field"><span className="v-flab">Note (optional)</span><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
          {primary("Postpone", () => run(() => postponePayback({ loanId: loan.id, newDue: date, note }), "Loan updated."))}
        </>
      );
    } else {
      body = (
        <>
          {question("Count it as spending in")}
          <div className="v-remchips" role="group" aria-label="Count it as spending in">
            {ctx.categories.map((c) => <button key={c.id} type="button" className="v-chipb" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.name}</button>)}
          </div>
          {loan.accountId ? null : (
            <>
              <CardStack label="Note it on" value={noteOn} onChange={setNoteOn} accounts={ctx.accounts} />
              <p className="v-xs v-muted v-remnote">This loan left no account, so pick where to list it. That balance does not change.</p>
            </>
          )}
          <p className="v-sm v-remnote"><span className="amt">{writeOffEffect(loan.from, owed, loan.borrower, ctx.categories.find((c) => c.id === category)?.name ?? null)}</span></p>
          {primary("Write off", () => (category === "" ? setError("Pick the category it counts against.") : run(() => writeOff({ loanId: loan.id, categoryId: category, accountId: loan.accountId ? null : noteOn }), "Loan written off.")))}
        </>
      );
    }
  } else if (ask.type === "card-due") {
    const save = (value: string) => {
      const fd = new FormData();
      fd.set("from", account);
      fd.set("to", ask.cardId);
      fd.set("amount", value);
      run(() => moveMoney({}, fd), "Payment recorded.");
    };
    if (step === "ask") {
      body = (
        <>
          {question("Have you paid it?")}
          <Rounds answers={[
            { label: "Paid in full", icon: "ok", onClick: () => go("acct") },
            { label: "Part of it", icon: "part", onClick: () => go("part") },
            { label: "Not yet", icon: "later", onClick: () => onSnooze() },
          ]} />
          <Link className="v-sm v-remnote" href={`/accounts/${ask.cardId}`}>See the card →</Link>
        </>
      );
    } else {
      body = (
        <>
          {question(step === "part" ? "How much, and which account?" : "Paid from which account?")}
          {step === "part" ? amountField("Amount paid (₱)") : null}
          {fromStack("Paid from")}
          {primary("Record payment", () => (step === "part" && !parsePesos(amount.trim()) ? setError("Enter an amount above zero.") : save(step === "part" ? amount : (ask.remaining / 100).toFixed(2))))}
        </>
      );
    }
  } else if (ask.type === "card") {
    body = step === "ask" ? (
      <>
        {question("What now?")}
        <Rounds answers={[
          { label: "See the card", icon: "card", href: `/accounts/${ask.cardId}` },
          { label: "Remind me later", icon: "later", onClick: () => go("date") },
        ]} />
      </>
    ) : (
      <>
        {question("Remind me on")}
        <DatePicker label="Remind me on" value={date} min={tomorrow} onChange={setDate} />
        <DateChips ctx={ctx} value={date} onPick={setDate} weeks={1} />
        {primary("Set reminder", () => onSnooze(date))}
      </>
    );
  } else if (ask.type === "office") {
    const day = ask.days[dayAt]!;
    const under = day.diff > 0;
    const diff = Math.abs(day.diff);
    const excess = ask.excess - usedExcess;
    const settle = (to: "pool" | "wants" | "savings" | "excess") =>
      run(() => settleDay({ date: day.date, under, to, amount: diff }), `${dayLabel(day.date)} settled.`, () => {
        if (to === "excess") setUsedExcess(usedExcess + diff);
        if (dayAt + 1 < ask.days.length) setDayAt(dayAt + 1);
        else onClose();
      });
    const later: Round = { label: "Later", icon: "later", onClick: () => onSnooze() };
    body = (
      <>
        {question(<>{dayAt > 0 ? "And " : ""}{dayLabel(day.date)}{day.skipped ? " (skipped)" : ""}: <span className="amt">{formatPesos(money(diff))}</span> {under ? "left. Put it in:" : "over. Take it from:"}</>)}
        <Rounds answers={(under
          ? [
              { label: "Pool", icon: "down" as const, onClick: () => settle("pool") },
              { label: "Wants", icon: "ok" as const, onClick: () => settle("wants") },
              { label: "Savings", icon: "up" as const, onClick: () => settle("savings") },
              later,
            ]
          : [
              { label: "Wants", icon: "ok" as const, onClick: () => settle("wants") },
              { label: "Contingency excess", icon: "down" as const, onClick: () => settle("excess"), disabled: excess < diff },
              later,
            ]).map((a) => ({ ...a, disabled: busy || ("disabled" in a && a.disabled) }))} />
        {busy ? <p className="v-xs v-muted v-remnote" role="status">Saving…</p> : null}
        <Link className="v-sm v-remnote" href="/budget">Open Budget →</Link>
      </>
    );
  }

  const second = ask.type === "office" ? dayAt > 0 : step !== "ask";
  const back = () => (ask.type === "office" ? setDayAt(dayAt - 1) : go("ask"));

  return (
    <div className={`v-qa v-remsheet v-k-${item.kind}`} inert={busy}>
      <div className="v-shh">
        <span className="v-remav" aria-hidden="true"><ReminderIcon name={item.icon} /></span>
        <div className="v-grow">
          <h2>{item.title}</h2>
          <div className="v-xs v-muted"><span className={item.sub.includes("₱") ? "amt" : undefined}>{item.sub}</span></div>
        </div>
        <button type="button" className="v-iconbtn v-s" onClick={onClose} aria-label="Close"><V13Icon name="x" /></button>
      </div>
      <div className="v-remsteps" role="img" aria-label={`Step ${second ? 2 : 1} of 2`}><i className="v-on" /><i className={second ? "v-on" : undefined} /></div>
      <div className="v-remmoney">
        <span className="v-xs">{item.word}</span>
        <b>{item.amount !== null ? <span className="amt">{formatPesos(item.amount)}</span> : item.pill}</b>
      </div>
      {body}
      {error ? <p className="v-flag v-bad" role="alert" style={{ margin: 0 }}>{error}</p> : null}
      {second ? <button type="button" className="v-btn v-ghost v-sm v-remback" onClick={back}>← Back</button> : null}
    </div>
  );
}
