"use client";

import { useState } from "react";
import { payProgress, type BillingPeriod } from "@/lib/cards/billing";
import { formatPesos, money } from "@/lib/domain/money";
import { shortDate } from "@/lib/now/format";
import { Money } from "@/components/v13/money";

const SLICE_COLORS = ["#4A7FE8", "#C08A12", "#12987A", "#64748B"];

/** One statement at a time: what it was, every payment toward it, and what was charged. */
export function Billing({ periods, head, actions }: { periods: BillingPeriod[]; head: React.ReactNode; actions: React.ReactNode }) {
  // The last statement first: it is the one waiting to be paid.
  const [end, setEnd] = useState<string | null>(null);
  const p = periods.find((x) => x.end === end) ?? periods[1] ?? periods[0];
  if (!p) {
    return (
      <div className="v-stack v-narrow">
        {head}
        <p className="v-note">Add the statement day and due day in Card settings to see billing periods and reminders.</p>
        <div className="v-cta">{actions}</div>
      </div>
    );
  }
  const { percent, segments } = payProgress(p);
  const count = p.payments.length;
  return (
    <div className="v-ccols">
      <div className="v-stack">
        {head}
        <section className="v-card v-stack" aria-labelledby="bp" style={{ gap: 10 }}>
          <h2 id="bp">Billing periods</h2>
          <div className="v-chips" role="group" aria-label="Statement">
            {periods.map((x, i) => (
              <button key={x.end} type="button" className="v-btn v-sm v-pchip" aria-pressed={x.end === p.end} onClick={() => setEnd(x.end)}>
                {i === 0 ? `Running · to ${shortDate(x.end)}` : `${shortDate(x.end)} statement`}
              </button>
            ))}
          </div>
          <div className="v-stat3">
            <div><small>{p.open ? "Charged" : "Statement"}</small><b><Money value={money(p.open ? p.spent : p.statement)} /></b></div>
            <div><small>Paid ({count})</small><b className="v-paid"><Money value={money(p.paid)} /></b></div>
            <div><small>{p.open ? "Owed now" : "Still to pay"}</small><b className={p.remaining > 0 ? "v-owing" : undefined}><Money value={money(p.remaining)} /></b></div>
          </div>
          <div className="v-paybar" role="img" aria-label={`${percent} percent paid in ${count} ${count === 1 ? "payment" : "payments"}`}>
            {segments.map((w, i) => <i key={i} style={{ width: `${w}%` }} />)}
          </div>
          <div className="v-row v-sp v-xs v-muted">
            <span>{percent}% paid</span>
            <span>{p.dueOn ? `due ${shortDate(p.dueOn)}` : ""}</span>
          </div>
          <div className="v-cta">{actions}</div>
        </section>
      </div>
      <div className="v-stack">
        <section className="v-card" aria-labelledby="pm">
          <h2 id="pm">{p.open ? "Payments this period" : "Payments on this statement"}</h2>
          <ol className="v-tl">
            {p.open ? null : (
              <li className="v-issued">
                <i aria-hidden="true" />
                <div>
                  <b>Statement issued</b>
                  <small>{shortDate(p.end)} · <Money value={money(p.statement)} /> to pay{p.dueOn ? ` by ${shortDate(p.dueOn)}` : ""}</small>
                </div>
              </li>
            )}
            {p.payments.map((x, i) => (
              <li key={i}>
                <i aria-hidden="true" />
                <div>
                  <b>Payment {i + 1}</b>
                  <small>{shortDate(x.on)}{x.from ? ` · from ${x.from}` : ""}</small>
                </div>
                <b><Money value={money(x.amount)} /></b>
              </li>
            ))}
          </ol>
          {count === 0 ? <p className="v-sm v-muted" style={{ margin: "6px 0 0" }}>No payments yet.</p> : null}
        </section>
        <Charged p={p} />
      </div>
    </div>
  );
}

function Charged({ p }: { p: BillingPeriod }) {
  const { slices, count } = p.charges;
  const total = slices.reduce((s, x) => s + x.amount, 0);
  const round = 2 * Math.PI * 56;
  const words = `${count} ${count === 1 ? "charge" : "charges"}`;
  return (
    <section className="v-card v-stack" aria-labelledby="wc" style={{ gap: 10 }}>
      <h2 id="wc">What was charged</h2>
      {total === 0 ? (
        <p className="v-sm v-muted" style={{ margin: 0 }}>Nothing charged in this period.</p>
      ) : (
        <div className="v-donutrow">
          <svg width="130" height="130" viewBox="0 0 150 150" role="img" aria-label={words}>
            {slices.map((s, i) => {
              const before = slices.slice(0, i).reduce((a, x) => a + x.amount, 0);
              return (
                <circle key={s.name} r="56" cx="75" cy="75" fill="none" stroke={SLICE_COLORS[i]} strokeWidth="22" transform="rotate(-90 75 75)" strokeDasharray={`${Math.max(0, (round * s.amount) / total - 2)} ${round}`} strokeDashoffset={(-round * before) / total}>
                  <title>{`${s.name}: ${Math.round((s.amount * 100) / total)}%`}</title>
                </circle>
              );
            })}
            <text className="amt v-donutsum" x="75" y="73" textAnchor="middle">{formatPesos(money(total)).replace(/\.00$/, "")}</text>
            <text className="v-donutn" x="75" y="91" textAnchor="middle">{words}</text>
          </svg>
          <ul className="v-legend">
            {slices.map((s, i) => (
              <li key={s.name}>
                <i aria-hidden="true" style={{ background: SLICE_COLORS[i] }} />
                <span>{s.name}</span>
                <b><Money value={money(s.amount)} /></b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
