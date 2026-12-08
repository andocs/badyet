"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { sendBill, unsendBill } from "@/app/(v13)/actions";
import { choosePayAccount } from "@/app/(v13)/pay-checklist/actions";
import { money } from "@/lib/domain/money";
import type { Bill } from "@/lib/now/summary";
import { useToast } from "./feedback";
import { V13Icon } from "./icons";
import { Money } from "./money";

const shake = (el: HTMLElement) => {
  el.classList.remove("v-shake");
  void el.offsetWidth; // restarts the animation
  el.classList.add("v-shake");
};

/** The cutoff's bills: ticking one records the payment from your pay account at once; unticking takes it back. */
export function BillList({ bills, accounts, payAccountId }: { bills: Bill[]; accounts: { id: string; name: string; kind: string }[]; payAccountId: string | null }) {
  const [list, apply] = useOptimistic(bills, (cur, c: { lineId: string; sent: boolean }) => cur.map((b) => (b.lineId === c.lineId ? { ...b, sent: c.sent } : b)));
  /** The bill waiting for you to say which account you pay from, and how often you have tried. */
  const [need, setNeed] = useState<{ lineId: string; tries: number } | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const toast = useToast();

  const pay = accounts.find((a) => a.id === payAccountId) ?? null;
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? "Account";
  const route = (b: Bill) => (!pay ? "No pay account yet" : pay.id === b.accountId ? `Paid from ${pay.name}` : `${pay.name} → ${nameOf(b.accountId)}`);
  const sent = list.filter((b) => b.sent);
  const lastBill = list.find((b) => b.lineId === last && b.sent) ?? null;
  const choices = accounts.filter((a) => a.kind !== "credit");

  const fail = (message: string) => {
    setError(message);
    toast(message, "bad");
  };
  /** `choose` saves the account as the pay account first. */
  const send = (b: Bill, from: string, choose = false) =>
    start(async () => {
      setError(null);
      setWorking(b.lineId);
      apply({ lineId: b.lineId, sent: true });
      const saved = choose ? await choosePayAccount(from) : null;
      if (saved?.error) return fail(saved.error);
      setNeed(null);
      const r = await sendBill({ lineId: b.lineId, from, amount: (b.amount / 100).toFixed(2) });
      if (r.error) fail(r.error);
      else setLast(b.lineId);
    });
  const undo = (b: Bill) => {
    if (!b.txnId) return setError(`${b.name} has no payment recorded here that can be taken back.`);
    start(async () => {
      setError(null);
      setWorking(b.lineId);
      apply({ lineId: b.lineId, sent: false });
      const r = await unsendBill(b.txnId!);
      if (r.error) fail(r.error);
      else setLast(null);
    });
  };
  const toggle = (b: Bill, box: HTMLElement) => {
    if (b.sent) return undo(b);
    if (pay) return send(b, pay.id);
    shake(box);
    setNeed((n) => ({ lineId: b.lineId, tries: (n?.tries ?? 0) + 1 }));
  };
  const wanted = need ? (list.find((b) => b.lineId === need.lineId) ?? null) : null;

  return (
    <section className="v-card" aria-labelledby="bt">
      <div className="v-row v-sp">
        <h2 id="bt">Bills and transfers</h2>
        {list.length > 0 ? <span className={`v-pill ${sent.length === list.length ? "v-ok" : ""}`}>{sent.length} of {list.length} sent</span> : null}
      </div>
      {list.length === 0 ? <p className="v-muted v-sm" style={{ marginTop: 8 }}>Budget lines that go to an account show here for the cutoff.</p> : null}
      <div style={{ marginTop: 6 }}>
        {list.map((b) => {
          const pending = busy && working === b.lineId;
          return (
            <div key={b.lineId} className={`v-billrow${b.sent ? " v-sent" : ""}${pending ? " v-pending" : ""}`}>
              <button type="button" className="v-chk" role="checkbox" aria-checked={b.sent} aria-busy={pending} aria-label={`Mark ${b.name} as sent`} disabled={busy} onClick={(e) => toggle(b, e.currentTarget)}>
                {pending ? <span className="v-spin" aria-hidden="true" /> : <V13Icon name="check" />}
              </button>
              <div className="v-grow">
                <b className="v-billname">{b.name}</b>
                <div className="v-xs v-muted">{route(b)}</div>
              </div>
              <b className="v-num"><Money value={b.amount} /></b>
            </div>
          );
        })}
      </div>
      {!pay && wanted ? (
        <div key={need!.tries} className="v-needpay v-shake" role="group" aria-label="Which account do you pay from?">
          <b className="v-sm">Which account do you pay from?</b>
          <div className="v-needopts">
            {choices.map((a) => <button key={a.id} type="button" className="v-chipb" disabled={busy} onClick={() => send(wanted, a.id, true)}>{a.name}</button>)}
          </div>
          <div className="v-xs v-muted">{choices.length > 0 ? "Asked once. After this, ticking is enough." : "Add an account under Accounts first."}</div>
        </div>
      ) : null}
      {lastBill ? (
        <div className="v-billundo" role="status">
          <span><Money value={lastBill.amount} /> · {route(lastBill)}</span>
          <button type="button" className="v-btn v-sm v-ghost" disabled={busy} onClick={() => undo(lastBill)}>Undo</button>
        </div>
      ) : null}
      {error ? <p className="v-flag v-bad" role="alert" style={{ marginTop: 8 }}>{error}</p> : null}
      <div className="v-row v-sp" style={{ marginTop: 10 }}>
        <Link className="v-sm" href="/pay-checklist">Pay checklist →</Link>
        {list.length > 0 ? <span className="v-sm"><span className="v-muted">Sent</span> <b><Money value={money(sent.reduce((t, b) => t + b.amount, 0))} /></b></span> : null}
      </div>
    </section>
  );
}
