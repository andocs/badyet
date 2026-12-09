"use client";

import { useState, useSyncExternalStore } from "react";
import { SlideSwitch } from "@/components/v13/kit/slide-switch";
import { Money } from "@/components/v13/money";
import { addMonths, monthOf, type YearMonth } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import { donutArcs, firstMonth, gridStep, historyView, monthName, monthShort, seriesColor, shortAmount, type HistoryData, type Range, type Slice } from "@/lib/history/months";
import { shortDate } from "@/lib/now/format";
import { HeroAmount } from "@/components/v13/hero-eye";

type View = ReturnType<typeof historyView>;

const RANGES = [{ value: "1", label: "Month" }, { value: "3", label: "3 months" }, { value: "6", label: "6 months" }, { value: "12", label: "Year" }];

// Chart tooltips carry amounts, so they follow the hide-amounts button too.
const subscribe = (notify: () => void) => {
  window.addEventListener("hide-amounts-change", notify);
  return () => window.removeEventListener("hide-amounts-change", notify);
};
const useHidden = () => useSyncExternalStore(subscribe, () => document.documentElement.dataset.hide === "1", () => false);

export function HistoryBoard({ data }: { data: HistoryData }) {
  const now = monthOf(data.today);
  const [month, setMonth] = useState<YearMonth>(now);
  const [range, setRange] = useState<Range>(1);
  const [picked, setPicked] = useState<string | null>(null);
  const v = historyView(data, month, range);
  const open = v.categories.find((s) => s.key === picked);
  const step = (by: number) => {
    setMonth(addMonths(month, by));
    setPicked(null);
  };
  const toggle = (key: string) => setPicked((p) => (p === key ? null : key));

  return (
    <div className="v-stack">
      <div className="v-row v-sp v-wrap">
        <h1>History</h1>
        <div className="v-row v-hstep">
          <button type="button" className="v-iconbtn v-s" aria-label="Earlier month" disabled={month <= firstMonth(data)} onClick={() => step(-1)}>‹</button>
          <b className="v-hmonth" aria-live="polite">{v.label}</b>
          <button type="button" className="v-iconbtn v-s" aria-label="Later month" disabled={month >= now} onClick={() => step(1)}>›</button>
        </div>
      </div>
      <div className="v-hrange">
        <SlideSwitch label="Range" options={RANGES} value={String(range)} onChange={(x) => { setRange(Number(x) as Range); setPicked(null); }} />
      </div>
      <section className="v-hero">
        <div className="v-lbl">{v.heading}</div>
        <HeroAmount>
          <div className="v-big"><Money value={money(v.total)} /></div>
        </HeroAmount>
        <div className="v-row v-wrap v-hpills">
          {v.change !== null ? (
            <span className="v-pill">
              {v.change === 0 ? `Same as ${v.versus}` : <><Money value={money(Math.abs(v.change))} /> {v.change < 0 ? "less" : "more"} than {v.versus}</>}
            </span>
          ) : null}
          <span className="v-pill"><Money value={money(v.perDay)} /> a day</span>
          <span className="v-pill">{v.count} {v.count === 1 ? "purchase" : "purchases"}</span>
        </div>
      </section>
      <div className="v-hgrid">
        <section className="v-card v-stack">
          <h2>By category</h2>
          <Donut slices={v.categories} total={v.total} count={`${v.categoryCount} ${v.categoryCount === 1 ? "category" : "categories"}`} picked={picked} onPick={toggle} />
          {open ? (
            <div>
              <h3>{open.name}</h3>
              <ul className="v-list">
                {open.rows.map((r) => (
                  <li key={r.id}>
                    <div className="v-grow">
                      <b>{r.merchant ?? (r.amount > 0 ? "Refund" : "Expense")}</b>
                      <div className="v-xs v-muted">{shortDate(r.date)} · {data.accounts[r.accountId] ?? "Removed account"}{r.amount > 0 ? " · refund" : ""}</div>
                    </div>
                    <Money value={money(-r.amount)} />
                  </li>
                ))}
              </ul>
            </div>
          ) : v.categories.length > 0 ? <div className="v-xs v-muted">Tap a category to see its purchases.</div> : null}
        </section>
        <section className="v-card v-stack">
          <h2>By account</h2>
          <Donut slices={v.accounts} total={v.total} count={`${v.accountCount} ${v.accountCount === 1 ? "account" : "accounts"}`} />
        </section>
        <section className="v-card v-stack">
          <h2>{month === now ? "Last six months" : `Six months to ${monthName(month)}`}</h2>
          <Bars bars={v.bars} />
        </section>
        <section className="v-card v-stack">
          <h2>{month === now ? "Pace against last month" : `${monthName(month)} against ${monthName(v.pace.previousMonth)}`}</h2>
          <Pace pace={v.pace} />
        </section>
        <section className="v-card v-stack">
          <h2>Where it went most</h2>
          {v.places.length === 0 ? <div className="v-muted">Nothing recorded.</div> : null}
          {v.places.map((p, i) => (
            <div className="v-row" key={p.name}>
              <span className="v-av" style={{ background: `color-mix(in srgb, ${seriesColor(i)} 76%, black)` }} aria-hidden="true">{p.name.slice(0, 1).toUpperCase()}</span>
              <div className="v-grow">
                <b>{p.name}</b>
                <div className="v-xs v-muted">{p.count} {p.count === 1 ? "purchase" : "purchases"}</div>
              </div>
              <b><Money value={money(p.total)} /></b>
            </div>
          ))}
        </section>
      </div>
      <div className="v-lbl">Spending you have confirmed, less refunds. Transfers, card payments and lending are not counted.</div>
    </div>
  );
}

function Donut({ slices, total, count, picked, onPick }: { slices: Slice[]; total: number; count: string; picked?: string | null; onPick?: (key: string) => void }) {
  // The slice or row under the pointer; the opened one stays lit when nothing is.
  const [hover, setHover] = useState<string | null>(null);
  const hidden = useHidden();
  const lit = hover ?? picked ?? null;
  const over = (key: string) => ({ onPointerEnter: () => setHover(key), onPointerLeave: () => setHover(null) });
  if (slices.length === 0) return <div className="v-muted">Nothing recorded.</div>;
  return (
    <div className="v-hdonut">
      <svg width="150" height="150" viewBox="0 0 150 150" role="img" aria-label={count}>
        {donutArcs(slices, 56).map((a) => (
          <circle key={a.key} className={[onPick ? "v-pickable" : "", lit === a.key ? "v-hot" : ""].join(" ").trim() || undefined} {...over(a.key)} r="56" cx="75" cy="75" fill="none" stroke={a.color} strokeWidth="22" strokeDasharray={`${a.length} ${a.rest}`} strokeDashoffset={-a.offset} transform="rotate(-90 75 75)" onClick={onPick ? () => onPick(a.key) : undefined}>
            <title>{`${a.name}: ${a.percent}%`}</title>
          </circle>
        ))}
        <text x="75" y="73" textAnchor="middle" className={hidden ? "v-hcentre" : "v-hcentre amt"}>{hidden ? "•••••" : `₱${shortAmount(total)}`}</text>
        <text x="75" y="91" textAnchor="middle">{count}</text>
      </svg>
      <div className="v-hlegend">
        {slices.map((s) => {
          const line = (
            <>
              <i style={{ background: s.color }} aria-hidden="true" />
              <span>{s.name}</span>
              <b><Money value={money(s.amount)} /></b>
            </>
          );
          return onPick ? (
            <button type="button" key={s.key} className={lit === s.key ? "v-hot" : undefined} {...over(s.key)} onFocus={() => setHover(s.key)} onBlur={() => setHover(null)} aria-expanded={picked === s.key} onClick={() => onPick(s.key)}>{line}</button>
          ) : (
            <div key={s.key} className={lit === s.key ? "v-hot" : undefined} {...over(s.key)}>{line}</div>
          );
        })}
      </div>
    </div>
  );
}

function Bars({ bars }: { bars: View["bars"] }) {
  const hidden = useHidden();
  const step = gridStep(Math.max(...bars.map((b) => b.total)));
  const y = (value: number) => 150 - (Math.max(0, value) / (step * 3)) * 134;
  return (
    <svg className="v-hchart" viewBox="0 0 380 172" role="img" aria-label="Spending by month">
      {[1, 2, 3].map((i) => (
        <g key={i}>
          <line x1="0" x2="380" y1={y(step * i)} y2={y(step * i)} stroke="var(--line)" />
          <text x="0" y={y(step * i) - 3} className="amt">{shortAmount(step * i)}</text>
        </g>
      ))}
      {bars.map((b, i) => {
        const centre = 31 + i * 63;
        const top = y(b.total);
        const round = Math.min(4, 150 - top);
        return (
          <g key={b.month}>
            <path d={`M${centre - 14} 150V${top + round}q0-${round} 4-${round}h20q4 0 4 ${round}V150z`} fill={i === 5 ? "var(--accent)" : seriesColor(0)}>
              <title>{hidden ? monthName(b.month) : `${monthName(b.month)}: ₱${shortAmount(b.total)}`}</title>
            </path>
            <text x={centre} y="165" textAnchor="middle">{monthShort(b.month)}</text>
            {i >= 4 ? <text x={centre} y={top - 5} textAnchor="middle" className={hidden ? "v-hvalue" : "v-hvalue amt"}>{hidden ? "•••" : shortAmount(b.total)}</text> : null}
          </g>
        );
      })}
    </svg>
  );
}

function Pace({ pace }: { pace: View["pace"] }) {
  const max = Math.max(1, ...pace.current, ...pace.previous);
  const x = (i: number) => (i / (pace.days - 1)) * 372 + 4;
  const y = (value: number) => 108 - (Math.max(0, value) / max) * 100;
  const points = (list: number[]) => list.map((value, i) => `${x(i)},${y(value)}`).join(" ");
  const end = pace.current.length - 1;
  return (
    <>
      <svg className="v-hchart" viewBox="0 0 380 130" role="img" aria-label={`${monthName(pace.month)} against ${monthName(pace.previousMonth)}, running total by day`}>
        <line x1="0" x2="380" y1="110" y2="110" stroke="var(--line)" />
        <polyline fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="5 4" points={points(pace.previous)} />
        <polyline fill="none" stroke="var(--accent)" strokeWidth="2.5" points={points(pace.current)} />
        <circle cx={x(end)} cy={y(pace.current[end]!)} r="4.5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />
        <text x="0" y="126">Day 1</text>
        <text x="380" y="126" textAnchor="end">Day {pace.days}</text>
      </svg>
      <div className="v-row v-xs v-muted">
        <span><b className="v-pos">━</b> {monthName(pace.month)}</span>
        <span>┅ {monthName(pace.previousMonth)}</span>
      </div>
    </>
  );
}
