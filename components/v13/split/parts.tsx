"use client";

import { useState } from "react";
import type { IsoDate } from "@/lib/domain/dates";
import { dueChips } from "@/lib/lending/model";
import { shortDate } from "@/lib/now/format";
import { V13Icon } from "../icons";
import { DatePicker } from "../pickers";

/** The pieces the Quick add, Inbox item and Edit item sheets share. */
export const fromText = (source: string) => (source === "Notification" ? "from a notification" : source.toLowerCase());

export function SheetHead({ id, icon, color, title, sub, onClose }: { id: string; icon: React.ReactNode; color: string; title: string; sub: string; onClose: () => void }) {
  return (
    <div className="v-shh">
      <span className="v-shic" style={{ background: color }} aria-hidden="true">{icon}</span>
      <div className="v-grow">
        <h2 id={id}>{title}</h2>
        <div className="v-xs v-muted">{sub}</div>
      </div>
      <button type="button" className="v-iconbtn v-s" onClick={onClose} aria-label="Close"><V13Icon name="x" /></button>
    </div>
  );
}

/** The gradient figure band. With `onChange` the amount is typed in it. */
export function Band({ label, value, onChange, sub, autoFocus }: { label: string; value: React.ReactNode; onChange?: (v: string) => void; sub: string; autoFocus?: boolean }) {
  return (
    <div className="v-band">
      <span className="v-bandk">{label}</span>
      {onChange ? (
        <input value={String(value)} inputMode="decimal" autoComplete="off" placeholder="0.00" aria-label="Amount" autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <span className="v-bandv">{value}</span>
      )}
      <span className="v-bands">{sub}</span>
    </div>
  );
}

const svg = (children: React.ReactNode) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
export const TYPE_ICONS = {
  spend: svg(<path d="M3 7h18v12H3zM3 11h18" />),
  transfer: svg(<path d="M4 8h14l-4-4M20 16H6l4 4" />),
  refund: svg(<><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></>),
  payback: svg(<><circle cx="12" cy="8" r="4" /><path d="M12 12v9M8 17l4 4 4-4" /></>),
};

/** One choice from a row of chips. */
export function Chips({ label, value, options, onPick }: { label: string; value: string | null; options: { value: string; label: string }[]; onPick: (v: string) => void }) {
  return (
    <div className="v-cats v-tight" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onPick(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function SwitchRow({ title, hint, label, on, onToggle }: { title: string; hint?: string; label?: string; on: boolean; onToggle: () => void }) {
  return (
    <div className="v-row v-sp" style={{ gap: 12 }}>
      <span><b>{title}</b>{hint ? <span className="v-xs v-muted" style={{ display: "block" }}>{hint}</span> : null}</span>
      <button type="button" className="v-sw" role="switch" aria-checked={on} aria-label={label ?? title} onClick={onToggle} />
    </div>
  );
}

/** "In 1 week", the next payday, or a day you pick. Without paydays only the first and last are offered. */
export function DueChips({ label, value, onChange, today, paydays }: { label: string; value: string; onChange: (v: string) => void; today: string; paydays: { first: number; second: number } | null }) {
  const [picking, setPicking] = useState(false);
  const quick = dueChips(today as IsoDate, paydays ?? { first: 15, second: 30 }, 1);
  const chips = [{ label: "In 1 week", date: quick[1]!.date }, ...(paydays ? [{ label: `Payday ${shortDate(quick[0]!.date)}`, date: quick[0]!.date }] : [])];
  const custom = picking || !chips.some((c) => c.date === value);
  return (
    <div className="v-field">
      <span className="v-flab">{label}</span>
      <div className="v-cats v-tight" role="group" aria-label={label}>
        {chips.map((c) => <button key={c.label} type="button" aria-pressed={!custom && value === c.date} onClick={() => { setPicking(false); onChange(c.date); }}>{c.label}</button>)}
        <button type="button" aria-pressed={custom} onClick={() => setPicking(true)}>Pick a day</button>
      </div>
      {custom ? <DatePicker label={label} value={value} min={today} onChange={onChange} /> : null}
    </div>
  );
}
