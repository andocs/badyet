"use client";

import { useState, useTransition } from "react";
import { saveHolidayAction } from "@/app/(v13)/settings/actions";
import type { HolidayChange } from "@/lib/holidays/store";
import { holidayDay, holidayPage, holidayRows, holidayYears, HOLIDAYS_PER_PAGE, type HolidayRow } from "@/lib/holidays/view";
import { useToast } from "./feedback";
import { DatePicker } from "./pickers";
import { SalaryDialog } from "./salary/salary-dialog";

const STATE = { "built-in": "Built-in", added: "Added", off: "Working day" } as const;

/** The holiday list on Settings: paydays move earlier and card due dates later around these days. */
export function HolidaysCard({ changes, today }: { changes: HolidayChange[]; today: string }) {
  const toast = useToast();
  const [busy, start] = useTransition();
  const years = holidayYears(changes);
  const [year, setYear] = useState(years.includes(Number(today.slice(0, 4))) ? Number(today.slice(0, 4)) : years[years.length - 1]!);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<HolidayRow | null>(null);
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rows = holidayRows(year, changes);
  // null = the page holding the next holiday.
  const [page, setPage] = useState<number | null>(null);
  const list = holidayPage(rows, page, today);
  const toYear = (y: number) => { setYear(y); setPage(null); };

  const save = (input: { date: string; action: "add" | "off" | "reset"; name?: string }, done: string) => {
    setError(null);
    start(async () => {
      const r = await saveHolidayAction(input);
      if (r.error) setError(r.error);
      else {
        setAdding(false);
        setOpen(null);
        setDate("");
        setName("");
        setYear(Number(input.date.slice(0, 4)));
        // Stay where you are, or jump to the page with the day just added.
        if (input.action === "add") setPage(Math.floor(holidayRows(Number(input.date.slice(0, 4)), changes).filter((h) => h.date < input.date).length / HOLIDAYS_PER_PAGE));
        toast(done);
      }
    });
  };

  return (
    <section className="v-card v-stack" aria-labelledby="hol">
      <div className="v-row v-sp" style={{ alignItems: "flex-start", gap: 12 }}>
        <div>
          <h2 id="hol">Holidays</h2>
          <div className="v-xs v-muted">Paydays move to the working day before; card due dates move to the next working day. Weekends always count.</div>
        </div>
        <button type="button" className="v-btn v-sm v-pri" style={{ whiteSpace: "nowrap" }} onClick={() => { setError(null); setAdding(true); }}>+ Add holiday</button>
      </div>
      <div className="v-row v-sp">
        <button type="button" className="v-iconbtn v-s" aria-label="Previous year" disabled={year <= years[0]!} onClick={() => toYear(year - 1)}>‹</button>
        <b className="v-disp" style={{ fontSize: 17 }}>{year}</b>
        <button type="button" className="v-iconbtn v-s" aria-label="Next year" disabled={year >= years[years.length - 1]!} onClick={() => toYear(year + 1)}>›</button>
      </div>
      <div className="v-hols">
        {rows.length === 0 ? <div className="v-xs v-muted">No holidays listed for this year yet.</div> : null}
        {list.shown.map((h) => (
          <button key={h.date} type="button" className={`v-hol ${h.state === "off" ? "v-off" : ""}`} onClick={() => { setError(null); setOpen(h); }}>
            <b>{holidayDay(h.date)}</b>
            <span>{h.name}</span>
            <span className={`v-pill ${h.state === "added" ? "v-ok" : ""}`}>{STATE[h.state]}</span>
            <i aria-hidden="true">›</i>
          </button>
        ))}
      </div>
      {list.pages > 1 ? (
        <div className="v-row v-sp">
          <button type="button" className="v-iconbtn v-s" aria-label="Previous holidays" disabled={list.page === 0} onClick={() => setPage(list.page - 1)}>‹</button>
          <span className="v-xs v-muted">{list.from}–{list.to} of {list.total}</span>
          <button type="button" className="v-iconbtn v-s" aria-label="More holidays" disabled={list.page >= list.pages - 1} onClick={() => setPage(list.page + 1)}>›</button>
        </div>
      ) : null}
      <div className="v-xs v-muted">Built-in days come from the yearly proclamation. Eid’l Fitr and Eid’l Adha are announced later: add them here.</div>

      <SalaryDialog open={adding} onClose={() => setAdding(false)} title="Add holiday">
        <div className="v-field"><span className="v-flab">Date</span><DatePicker label="Date" value={date} onChange={setDate} /></div>
        <label className="v-field"><span className="v-flab">Name</span><input value={name} maxLength={60} placeholder="Eid’l Fitr, company holiday…" onChange={(e) => setName(e.target.value)} /></label>
        {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
        <button type="button" className="v-btn v-pri" disabled={busy || !date} aria-busy={busy} onClick={() => save({ date, action: "add", name }, "Holiday added.")}>{busy ? "Saving…" : "Add holiday"}</button>
      </SalaryDialog>

      <SalaryDialog open={open !== null} onClose={() => setOpen(null)} title={open?.name ?? "Holiday"} sub={open ? `${holidayDay(open.date)} ${open.date.slice(0, 4)} · ${open.state === "added" ? "added by you" : "built-in"}` : undefined}>
        {error ? <p className="v-flag v-bad" role="alert">{error}</p> : null}
        {open?.state === "off" ? (
          <button type="button" className="v-btn v-pri" disabled={busy} onClick={() => save({ date: open.date, action: "reset" }, "Restored as a holiday.")}>Restore as a holiday</button>
        ) : open?.state === "added" ? (
          <button type="button" className="v-btn v-redb" disabled={busy} onClick={() => save({ date: open.date, action: "reset" }, "Holiday removed.")}>Remove</button>
        ) : open ? (
          <button type="button" className="v-btn v-redb" disabled={busy} onClick={() => save({ date: open.date, action: "off" }, "Now counted as a working day.")}>Count as a working day</button>
        ) : null}
      </SalaryDialog>
    </section>
  );
}
