"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { parseReminderState, popupDue, REMINDER_STORE_KEY, reminderId, shownReminders, snooze, type ReminderState } from "@/lib/cards/inbox";
import { formatPesos } from "@/lib/domain/money";
import { dayLabel } from "@/lib/now/format";
import { byDate, type ReminderItem } from "@/lib/now/reminder-items";
import { AnswerSheet, type AnswerContext } from "../reminders/answer-sheet";
import { ReminderIcon } from "../reminders/icons";

const CHANGED = "card-reminders-changed";

const read = (): string => {
  try {
    return localStorage.getItem(REMINDER_STORE_KEY) ?? "";
  } catch {
    return "";
  }
};
const write = (s: ReminderState) => {
  try {
    localStorage.setItem(REMINDER_STORE_KEY, JSON.stringify(s));
  } catch {}
  window.dispatchEvent(new Event(CHANGED));
};
const subscribe = (cb: () => void) => {
  window.addEventListener(CHANGED, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(CHANGED, cb);
    window.removeEventListener("storage", cb);
  };
};

/** A line with a peso figure is hidden with the other amounts. */
const amt = (text: string) => (text.includes("₱") ? "amt" : undefined);

function Figure({ item }: { item: ReminderItem }) {
  return <span className="v-rempill">{item.amount !== null ? <span className="v-num amt">{formatPesos(item.amount)}</span> : item.pill}</span>;
}

/** The bell on Now: everything waiting for an answer, a sheet to answer it, and once a day a pop-up for the most urgent one. */
export function RemindersBell({ items, ctx }: { items: ReminderItem[]; ctx: AnswerContext }) {
  const { today } = ctx;
  // null on the server and while hydrating, so nothing put off on this device flashes up.
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const state = useMemo(() => parseReminderState(raw), [raw]);
  const bell = useRef<HTMLButtonElement>(null);
  const drop = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [answering, setAnswering] = useState<ReminderItem | null>(null);
  const onBusy = useCallback((busy: boolean) => { locked.current = busy; }, []);

  // A card payment is asked about before anything else.
  const ranked = useMemo(() => [...items].sort((a, b) => Number(b.ask.type === "card-due") - Number(a.ask.type === "card-due")), [items]);

  const [firstStep, setFirstStep] = useState<"ask" | "acct">("ask");
  useEffect(() => {
    // Back from the payslip builder: straight to choosing the account.
    if (new URLSearchParams(window.location.search).get("pay") === "acct") {
      const payday = ranked.find((r) => r.ask.type === "payday");
      if (payday) {
        // After this paint, so the sheet opens on a rendered page.
        const timer = window.setTimeout(() => {
          window.history.replaceState(null, "", window.location.pathname);
          setFirstStep("acct");
          setAnswering(payday);
        });
        return () => window.clearTimeout(timer);
      }
    }
    const now = parseReminderState(read());
    if (!popupDue(ranked, now, today)) return;
    write({ ...now, popped: today });
    popup.current?.showModal();
  }, [ranked, today]);

  useEffect(() => {
    if (answering && sheet.current && !sheet.current.open) sheet.current.showModal();
  }, [answering]);

  /** Under the bell, its right edge on the bell's, never off the screen. */
  const place = useCallback(() => {
    const el = drop.current;
    const r = bell.current?.getBoundingClientRect();
    if (!el || !r) return;
    const width = Math.min(360, window.innerWidth - 28);
    const top = r.bottom + 8;
    el.style.width = `${width}px`;
    el.style.left = `${Math.min(Math.max(14, r.right - width), window.innerWidth - width - 14)}px`;
    el.style.top = `${top}px`;
    el.style.maxHeight = `${Math.max(200, Math.min(600, window.innerHeight - top - 14))}px`;
  }, []);
  useEffect(() => {
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [place]);

  const list = raw === null ? [] : shownReminders(items, state, today);
  const urgent = raw === null ? null : (shownReminders(ranked, state, today).find((r) => r.tone === "warn") ?? null);
  const more = list.length - 1;
  const closePopup = () => popup.current?.close();
  const closeSheet = () => sheet.current?.close();
  const open = (item: ReminderItem) => {
    drop.current?.hidePopover();
    closePopup();
    setFirstStep("ask");
    setAnswering(item);
  };

  return (
    <>
      <button ref={bell} type="button" className="v-iconbtn v-bell" popoverTarget="v-reminders" onClick={place} aria-label={`Reminders, ${list.length} waiting`}>
        <svg className="v-i" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
        </svg>
        {list.length > 0 ? <span className="v-bellcount" aria-hidden="true">{list.length}</span> : null}
      </button>

      <div ref={drop} id="v-reminders" popover="auto" className="v-remdrop" role="dialog" aria-label="Reminders">
        <h2>Reminders</h2>
        {list.length === 0 ? <p className="v-sm v-muted">Nothing waiting.</p> : null}
        {byDate(list, today).map((group) => (
          <div key={group.date}>
            <div className="v-remday">
              <span>{dayLabel(group.date)}</span>
              {group.note ? <em className={group.note === "Today" ? "v-ok" : undefined}>{group.note}</em> : null}
            </div>
            {group.items.map((item) => (
              <button key={reminderId(item)} type="button" className={`v-remline v-k-${item.kind}`} onClick={() => open(item)}>
                <span className="v-remav" aria-hidden="true"><ReminderIcon name={item.icon} /></span>
                <span className="v-grow">
                  <b>{item.title}</b>
                  <span className="v-xs v-muted"><span className={amt(item.sub)}>{item.sub}</span></span>
                </span>
                <Figure item={item} />
              </button>
            ))}
          </div>
        ))}
      </div>

      <dialog ref={popup} className="v-fdlg" aria-label="Reminder">
        {urgent ? (
          <div className={`v-qa v-remsheet v-rempopup v-k-${urgent.kind}`}>
            <span className="v-remav" aria-hidden="true"><ReminderIcon name={urgent.icon} /></span>
            <h2>{urgent.title}</h2>
            <div className="v-sm v-muted"><span className={amt(urgent.sub)}>{urgent.sub}</span></div>
            <Figure item={urgent} />
            <button type="button" className="v-btn v-pri v-wide" onClick={() => open(urgent)}>Answer</button>
            <button type="button" className="v-btn v-wide" onClick={() => { closePopup(); write(snooze(urgent, state, today)); }}>Remind me tomorrow</button>
            {more > 0 ? <div className="v-xs v-muted">{more} more {more === 1 ? "reminder" : "reminders"} under the bell</div> : null}
            <button type="button" className="v-btn v-sm v-ghost" onClick={closePopup}>Close</button>
          </div>
        ) : null}
      </dialog>

      <dialog
        ref={sheet}
        className="v-fdlg"
        aria-label={answering?.title ?? "Reminder"}
        onClose={() => setAnswering(null)}
        onClick={(e) => e.target === sheet.current && !locked.current && closeSheet()}
        onCancel={(e) => { if (locked.current) e.preventDefault(); }}
      >
        {answering ? (
          <AnswerSheet
            key={reminderId(answering)}
            item={answering}
            ctx={ctx}
            first={answering.ask.type === "payday" ? firstStep : "ask"}
            onClose={closeSheet}
            onBusy={onBusy}
            onSnooze={(until) => { write(snooze(answering, parseReminderState(read()), today, until)); closeSheet(); }}
          />
        ) : null}
      </dialog>
    </>
  );
}
