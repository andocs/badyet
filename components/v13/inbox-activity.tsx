"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useId, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { addMonths, makeDate, monthOf, parts, type IsoDate } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import { isoWeekday } from "@/lib/engine/months";
import { customRange, DATE_PRESETS, dateName, dayName, filterQuery, PAGE_ROWS, type ActivityFilter } from "@/lib/inbox/activity";
import { manilaDate } from "@/lib/now/summary";
import { Money } from "./money";
import { SkeletonRow } from "./kit/skeleton";
import { Pager } from "./pager";

export interface Activity {
  /** What the rows below were found with. */
  filter: ActivityFilter;
  /** The items in the rows shown, both sides of a transfer included. */
  ids: string[];
  /** Rows that match, shown or not. */
  total: number;
  /** The page of rows shown, from 1. */
  page: number;
  /** There are more rows than one request reads. */
  capped: boolean;
  /** Money out per day, in centavos. */
  totals: Record<string, number>;
  failed: boolean;
}

type Part = "date" | "account" | "category";
interface Option { value: string; label: string; color?: string }

/** All activity: search, filters and the rows under day headings. The server does the finding, from the address. */
export function InboxActivity<R extends { t: { id: string; occurredAt: string } }>({ activity, rows, today, accounts, categories, renderRow }: { activity: Activity; rows: R[]; today: IsoDate; accounts: Option[]; categories: Option[]; renderRow: (row: R) => ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [filter, setFilter] = useOptimistic(activity.filter);
  /** What is in the search box before the list has caught up. */
  const [typed, setTyped] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const find = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const apply = (patch: Partial<ActivityFilter>) => {
    const next = { ...filter, q: typed ?? filter.q, page: 1, ...patch };
    start(() => {
      setFilter(next);
      setTyped(null);
      router.replace(`/inbox${filterQuery(next)}`, { scroll: false });
    });
  };
  // Searching waits for a pause in the typing.
  useEffect(() => {
    if (typed === null || typed === filter.q) return;
    const timer = setTimeout(() => apply({}), 350);
    return () => clearTimeout(timer);
  });

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!find.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const names: Record<Part, string> = {
    date: filter.date ? dateName(filter.date, today) : "",
    account: accounts.find((a) => a.value === filter.account)?.label ?? "",
    category: categories.find((c) => c.value === filter.category)?.label ?? "",
  };
  const on = (Object.keys(names) as Part[]).filter((k) => filter[k] !== "");
  const filtering = on.length > 0 || filter.q.trim() !== "";
  const count = `${activity.total}${activity.capped ? "+" : ""}`;

  return (
    <div className="v-card">
      <div className="v-find" ref={find}>
        <input type="search" value={typed ?? filter.q} maxLength={80} placeholder="Search a shop or a person" aria-label="Search a shop or a person" onChange={(e) => setTyped(e.target.value)} />
        <button ref={toggle} type="button" className="v-btn v-sm" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
          Filter{on.length ? <span className="v-fcount">{on.length}</span> : null}
        </button>
        {open ? (
          <FilterPanel id={panelId} filter={filter} names={names} today={today} accounts={accounts} categories={categories} apply={apply}>
            <button type="button" className="v-btn v-sm v-ghost" onClick={() => apply({ date: "", account: "", category: "" })}>Clear all</button>
            <button type="button" className="v-btn v-sm v-pri" onClick={() => { setOpen(false); toggle.current?.focus(); }}>Show {pending ? "…" : count}</button>
          </FilterPanel>
        ) : null}
      </div>
      {on.length ? (
        <div className="v-factive">
          {on.map((k) => (
            <button key={k} type="button" aria-label={`Remove filter ${names[k] || k}`} onClick={() => apply({ [k]: "" })}>{names[k] || k} <span aria-hidden="true">✕</span></button>
          ))}
        </div>
      ) : null}

      {/* A new search or filter is on its way (turning the page keeps the rows and spins the pager). */}
      {pending && filterQuery({ ...filter, page: 1 }) !== filterQuery({ ...activity.filter, page: 1 }) ? (
        <div role="status" aria-label="Loading">{Array.from({ length: 5 }, (_, i) => <SkeletonRow key={i} />)}</div>
      ) : activity.failed ? (
        <p className="v-flag v-bad" role="alert">Could not load your activity. Try again.</p>
      ) : rows.length === 0 ? (
        <p className="v-muted v-fnone" role="status">{filtering ? "Nothing matches. Clear a filter." : "Nothing yet. Spending you add with + shows up here."}</p>
      ) : (
        <ul className="v-list" aria-busy={pending}>
          {rows.map((row, i) => {
            const day = manilaDate(row.t.occurredAt);
            const total = activity.totals[day];
            return (
              <Fragment key={row.t.id}>
                {i === 0 || manilaDate(rows[i - 1]!.t.occurredAt) !== day ? (
                  <li className="v-dayrow">
                    <span>{dayName(day, today)}</span>
                    {total ? <Money value={money(-total)} /> : null}
                  </li>
                ) : null}
                <li>{renderRow(row)}</li>
              </Fragment>
            );
          })}
        </ul>
      )}

      <Pager page={activity.page} size={PAGE_ROWS} total={activity.total} more={activity.capped} busy={pending} onPage={(page) => apply({ page })} />
      {activity.capped && activity.page * PAGE_ROWS >= activity.total ? <p className="v-xs v-muted v-fnone">For anything older, filter by date.</p> : null}
    </div>
  );
}

/** A panel under the Filter button: one row per filter, one open at a time. */
function FilterPanel({ id, filter, names, today, accounts, categories, apply, children }: { id: string; filter: ActivityFilter; names: Record<Part, string>; today: IsoDate; accounts: Option[]; categories: Option[]; apply: (patch: Partial<ActivityFilter>) => void; children: ReactNode }) {
  const [part, setPart] = useState<Part | null>("date");
  const [picking, setPicking] = useState(() => customRange(filter.date) !== null);

  const options = (key: Part, list: Option[], any: string) => (
    <div className="v-fopts">
      {[{ value: "", label: any } as Option, ...list].map((o) => (
        <button key={o.value} type="button" aria-pressed={filter[key] === o.value && !(key === "date" && picking)} onClick={() => { if (key === "date") setPicking(false); apply({ [key]: o.value }); }}>
          {o.color ? <i style={{ background: o.color }} aria-hidden="true" /> : null}
          {o.label}
        </button>
      ))}
      {key === "date" ? <button type="button" aria-pressed={picking} onClick={() => setPicking(!picking)}>Pick dates</button> : null}
    </div>
  );
  const row = (key: Part, title: string, any: string, body: ReactNode) => (
    <div className="v-facc">
      <button type="button" aria-expanded={part === key} onClick={() => setPart(part === key ? null : key)}>
        <span>{title}</span>
        <span>{names[key] || any}</span>
      </button>
      {part === key ? <div>{body}</div> : null}
    </div>
  );

  return (
    <div className="v-fdrop" id={id} role="group" aria-label="Filter">
      {row("date", "Date", "Any date", (
        <>
          {options("date", [...DATE_PRESETS], "Any date")}
          {picking ? <RangeCalendar value={filter.date} today={today} onPick={(date) => apply({ date })} /> : null}
        </>
      ))}
      {row("account", "Account", "All", options("account", accounts, "All"))}
      {row("category", "Category", "All", options("category", categories, "All"))}
      <div className="v-ffoot">{children}</div>
    </div>
  );
}

/** Tap the first day, then the last. */
function RangeCalendar({ value, today, onPick }: { value: string; today: IsoDate; onPick: (date: string) => void }) {
  const range = customRange(value);
  const [month, setMonth] = useState(() => monthOf(range?.from ?? today));
  const [first, setFirst] = useState<IsoDate | null>(null);
  const from = first ?? range?.from;
  const to = first ?? range?.to;
  const blanks = isoWeekday(makeDate(month, 1)) % 7;
  const days = parts(makeDate(month, 31)).day;
  const title = new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-PH", { month: "long", year: "numeric", timeZone: "UTC" });

  const tap = (d: IsoDate) => {
    const [a, b] = [first ?? d, d].sort();
    setFirst(first ? null : d);
    onPick(`${a}..${b}`);
  };

  return (
    <div>
      <div className="v-row v-sp v-fmonth">
        <button type="button" className="v-iconbtn v-s" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
        <b aria-live="polite">{title}</b>
        <button type="button" className="v-iconbtn v-s" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}>›</button>
      </div>
      <div className="v-frange">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i} aria-hidden="true">{d}</span>)}
        {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = makeDate(month, i + 1);
          const end = d === from || d === to;
          const inside = !!from && !!to && d > from && d < to;
          return (
            <button key={d} type="button" className={end ? "v-end" : inside ? "v-in" : ""} aria-pressed={end || inside} aria-label={`${i + 1} ${title}`} onClick={() => tap(d)}>{i + 1}</button>
          );
        })}
      </div>
      <div className="v-xs v-muted">{first ? "Now tap the last day." : "Tap the first day, then the last."}</div>
    </div>
  );
}
