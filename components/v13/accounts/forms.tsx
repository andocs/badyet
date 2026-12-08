"use client";

import { useState } from "react";
import { cardQuickAmounts, shownAfter } from "@/lib/ui/popups";
import { formatPesos, money, parsePesos } from "@/lib/domain/money";
import { CardStack, type StackAccount } from "../kit/card-stack";
import { Band } from "../sheet";

const peso = (n: number) => formatPesos(money(n));
const KIND_NAME: Record<string, string> = { ewallet: "E-wallet", debit: "Debit", savings: "Savings", credit: "Credit", cash: "Cash" };

export interface MoveAccount {
  id: string;
  name: string;
  kind: string;
  color: string;
  /** Centavos; a card's owed amount is negative. */
  balance: number;
  /** A card's unpaid statement, in centavos. */
  statement: number | null;
}

/** Move money: a card stack for each side, the amount, and both balances after. */
export function MoveFields({ accounts, initialFrom }: { accounts: MoveAccount[]; /** The account the pop-up was opened from. */ initialFrom?: string }) {
  const [from, setFrom] = useState(initialFrom ?? accounts[0]!.id);
  const [to, setTo] = useState(accounts[1]!.id);
  const [amount, setAmount] = useState("");
  const source = accounts.find((a) => a.id === from) ?? accounts[0]!;
  const target = accounts.find((a) => a.id === to && a.id !== source.id) ?? accounts.find((a) => a.id !== source.id)!;
  const stack = (a: MoveAccount): StackAccount => ({ id: a.id, name: a.name, kind: KIND_NAME[a.kind] ?? a.kind, color: a.color, balanceText: a.kind === "credit" ? `owes ${peso(Math.max(0, -a.balance))}` : peso(a.balance) });
  const cents = parsePesos(amount);
  const quick = target.kind === "credit" ? cardQuickAmounts(Math.max(0, -target.balance), target.statement) : [];
  const after = (a: MoveAccount, move: number) => (
    <div className="v-r"><span className="v-muted">{a.name} {a.kind === "credit" ? "owed after" : "after"}</span><span className="num">{peso(shownAfter(a.kind, a.balance, move))}</span></div>
  );
  return (
    <>
      <CardStack label="From" name="from" value={source.id} accounts={accounts.map(stack)} onChange={setFrom} />
      <CardStack label="To" name="to" value={target.id} accounts={accounts.filter((a) => a.id !== source.id).map(stack)} onChange={setTo} />
      <Band label="Amount (₱)">
        <input name="amount" value={amount} inputMode="decimal" autoComplete="off" required placeholder="0.00" onChange={(e) => setAmount(e.target.value)} />
      </Band>
      {quick.length > 0 ? (
        <div className="v-chips">
          {quick.map((q) => <button key={q.label} type="button" className="v-chipb" aria-pressed={cents === q.amount} onClick={() => setAmount((q.amount / 100).toFixed(2))}>{q.label} {peso(q.amount)}</button>)}
        </div>
      ) : null}
      {cents !== undefined && cents > 0 ? <div className="v-calc">{after(source, -cents)}{after(target, cents)}</div> : null}
    </>
  );
}

/** Reconcile: the real balance, the sum behind the app's figure (children), and the difference as you type. */
export function ReconcileFields({ credit, app, children }: { credit: boolean; /** What the app shows now, in centavos (owed, for a card). */ app: number; children?: React.ReactNode }) {
  const [text, setText] = useState("");
  const entered = parsePesos(text);
  return (
    <>
      <Band label={credit ? "What you owe right now (₱)" : "What the bank or wallet shows now (₱)"}>
        <input name="balance" value={text} inputMode="decimal" autoComplete="off" required autoFocus placeholder="0.00" onChange={(e) => setText(e.target.value)} />
      </Band>
      {children}
      <div className="v-calc" aria-live="polite">
        <div className="v-r"><span className="v-muted">{credit ? "Owed in the app" : "Balance in the app"}</span><span className="num">{peso(app)}</span></div>
        <div className="v-r v-t"><span>Difference</span><span className="num">{entered === undefined ? "—" : `${entered > app ? "+" : ""}${peso(entered - app)}`}</span></div>
      </div>
      <div className="v-note">Something missing? <b>Add it as spending</b> instead of adjusting.</div>
    </>
  );
}

function Preview({ color, name, sub, figure }: { color: string; name: string; sub: string; figure: string }) {
  return (
    <div className="v-pvcard" style={{ "--c": color } as React.CSSProperties} aria-hidden="true">
      <b>{name}</b>
      <small>{sub}</small>
      <span>{figure}</span>
    </div>
  );
}

function Colors({ colors, value, onChange }: { colors: readonly string[]; value: string; onChange: (c: string) => void }) {
  return (
    <div>
      <input type="hidden" name="color" value={value} />
      <div className="v-kitlab" style={{ marginBottom: 8 }}>Card colour</div>
      <div className="v-colors" role="group" aria-label="Card colour">
        {colors.map((c) => <button key={c} type="button" className="v-swatch" style={{ background: c }} aria-pressed={value === c} aria-label={c} onClick={() => onChange(c)} />)}
      </div>
    </div>
  );
}

function Field({ label, name, value, onChange, ...input }: { label: string; name: string; value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "name">) {
  return (
    <label className="v-field">
      <span className="v-flab">{label}</span>
      <input {...input} name={name} value={value} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** Add account (with `kinds`) or edit one (with `account`): a card preview on top that follows what you type. */
export function AccountFields({ colors, kinds, account }: { colors: readonly string[]; kinds?: readonly string[]; account?: { id: string; name: string; kind: string; institution: string | null; last4: string | null; color: string; figure: string } }) {
  const [f, setF] = useState({
    kind: account?.kind ?? kinds?.[0] ?? "ewallet",
    name: account?.name ?? "",
    institution: account?.institution ?? "",
    last4: account?.last4 ?? "",
    color: account && colors.includes(account.color) ? account.color : colors[0]!,
    opening: "",
    creditLimit: "",
    statementDay: "",
    dueDay: "",
  });
  const set = (key: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [key]: v }));
  const credit = f.kind === "credit";
  const figure = account ? account.figure : `${peso(parsePesos(f.opening) ?? 0)}${credit ? " owed" : ""}`;
  return (
    <>
      {account ? <input type="hidden" name="account" value={account.id} /> : null}
      <Preview color={f.color} name={f.name || (credit ? "New card" : "New account")} sub={`${KIND_NAME[f.kind] ?? f.kind}${f.last4 ? ` ·· ${f.last4}` : ""}`} figure={figure} />
      {kinds ? (
        <div>
          <input type="hidden" name="kind" value={f.kind} />
          <div className="v-kitlab" style={{ marginBottom: 8 }}>Kind</div>
          <div className="v-chips" role="group" aria-label="Kind">
            {kinds.map((k) => <button key={k} type="button" className="v-chipb" aria-pressed={f.kind === k} onClick={() => set("kind")(k)}>{KIND_NAME[k] ?? k}</button>)}
          </div>
        </div>
      ) : null}
      <Field label="Name" name="name" value={f.name} onChange={set("name")} maxLength={30} required />
      <div className="v-two">
        <Field label="Bank or wallet (optional)" name="institution" value={f.institution} onChange={set("institution")} maxLength={40} />
        <Field label="Last 4 digits (optional)" name="last4" value={f.last4} onChange={set("last4")} inputMode="numeric" maxLength={4} />
      </div>
      {kinds ? <Field label={credit ? "Amount you owe now (₱)" : "Balance now (₱)"} name="opening" value={f.opening} onChange={set("opening")} inputMode="decimal" placeholder="0.00" /> : null}
      {kinds && credit ? (
        <div className="v-sec">
          <div className="v-kitlab">Limit and billing</div>
          <Field label="Credit limit (₱)" name="creditLimit" value={f.creditLimit} onChange={set("creditLimit")} inputMode="decimal" />
          <div className="v-two">
            <Field label="Statement day" name="statementDay" value={f.statementDay} onChange={set("statementDay")} inputMode="numeric" maxLength={2} />
            <Field label="Due day" name="dueDay" value={f.dueDay} onChange={set("dueDay")} inputMode="numeric" maxLength={2} />
          </div>
        </div>
      ) : null}
      <Colors colors={colors} value={f.color} onChange={set("color")} />
      <p className="v-xs v-muted" style={{ margin: 0 }}>Only the last four digits are kept. {kinds ? "Never type a full card or account number." : "The kind and the balance do not change here."}</p>
    </>
  );
}

/** The drop area for the receive-QR image: drop a file on it, or tap to choose. */
export function QrDrop({ account }: { account: string }) {
  const [over, setOver] = useState(false);
  const [file, setFile] = useState("");
  return (
    <>
      <input type="hidden" name="account" value={account} />
      <label className={`v-drop${over ? " v-over" : ""}`} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
        <b>{file || "Drop the image of your receive QR"}</b>
        <span className="v-xs v-muted">or tap to choose · PNG, JPEG or WebP, up to 1 MB</span>
        {/* The input covers the whole area, so the browser's own drop puts the file in it. */}
        <input name="file" type="file" accept="image/png,image/jpeg,image/webp" required aria-label="Image of your receive QR" onChange={(e) => setFile(e.target.files?.[0]?.name ?? "")} />
      </label>
      <p className="v-xs v-muted" style={{ margin: 0 }}>Saved so you can show it when someone pays you. Only the receive QR, never a card number.</p>
    </>
  );
}
