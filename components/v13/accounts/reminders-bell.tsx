"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { isRead, markAllRead, parseReminderState, popupDue, REMINDER_STORE_KEY, shownReminders, snooze, unreadCount, urgentReminder, type ReminderState } from "@/lib/cards/inbox";
import type { CardReminder } from "@/lib/cards/reminders";
import type { IsoDate } from "@/lib/domain/dates";

const CHANGED = "card-reminders-changed";
const MARK = { due: "!", limit: "%", statement: "i", fresh: "i", target: "★" } as const;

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

const href = (r: CardReminder) => `/accounts/${r.cardId}${r.type === "due" ? "?pay=1" : ""}`;
/** A line with a peso figure is hidden with the other amounts. */
const amt = (text: string) => (text.includes("₱") ? "amt" : undefined);

/** The bell on Now: the list of card reminders, and once a day a pop-up for the most urgent one. */
export function RemindersBell({ reminders, today }: { reminders: CardReminder[]; today: IsoDate }) {
  // null on the server and while hydrating, so nothing read on this device flashes as new.
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const state = useMemo(() => parseReminderState(raw), [raw]);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const now = parseReminderState(read());
    if (!popupDue(reminders, now, today)) return;
    write({ ...now, popped: today });
    dialog.current?.showModal();
  }, [reminders, today]);

  const list = raw === null ? [] : shownReminders(reminders, state, today);
  const count = raw === null ? 0 : unreadCount(reminders, state, today);
  const urgent = raw === null ? null : urgentReminder(reminders, state, today);
  const more = list.length - 1;
  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" className="v-btn v-bell" popoverTarget="v-reminders" aria-label={`Reminders, ${count} new`}>
        <svg className="v-i" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
        </svg>
        <span className="v-bellword">Reminders</span>
        {count > 0 ? <span className="v-bellcount">{count}</span> : null}
      </button>

      <div id="v-reminders" popover="auto" className="v-card v-remlist" role="dialog" aria-label="Reminders">
        <div className="v-row v-sp">
          <h2>Reminders</h2>
          {count > 0 ? <button type="button" className="v-btn v-sm v-ghost" onClick={() => write(markAllRead(list, state))}>Mark all read</button> : null}
        </div>
        {list.length === 0 ? <p className="v-sm v-muted">Nothing to remind you about.</p> : null}
        {list.map((r) => (
          <div key={r.key} className={`v-rem${isRead(r, state) ? " v-seen" : ""}`}>
            <span className={`v-remic v-r-${r.type}`} aria-hidden="true">{MARK[r.type]}</span>
            <div className="v-grow">
              <b className={amt(r.title)}>{r.title}</b>
              <div className="v-xs v-muted"><span className={amt(r.detail)}>{r.detail}</span></div>
              <div className="v-row" style={{ gap: 8, marginTop: 8 }}>
                <Link className={`v-btn v-sm${r.type === "due" ? " v-pri" : ""}`} href={href(r)}>{r.type === "due" ? "Record payment" : "See card"}</Link>
                <button type="button" className="v-btn v-sm v-ghost" onClick={() => write(snooze(r, state, today))}>Later</button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <dialog ref={dialog} className="v-fdlg" aria-label="Card reminder">
        {urgent ? (
          <div className="v-qa v-rempop">
            <span className={`v-remic v-r-${urgent.type}`} aria-hidden="true">{MARK[urgent.type]}</span>
            <h2 className={amt(urgent.title)}>{urgent.title}</h2>
            <div className="v-sm v-muted"><span className={amt(urgent.text)}>{urgent.text}</span></div>
            <Link className="v-btn v-pri" href={`/accounts/${urgent.cardId}?pay=1`}>Record payment</Link>
            <button type="button" className="v-btn" onClick={() => { close(); write(snooze(urgent, state, today)); }}>Remind me tomorrow</button>
            {more > 0 ? <div className="v-xs v-muted">{more} more {more === 1 ? "reminder" : "reminders"} under the bell</div> : null}
            <button type="button" className="v-btn v-sm v-ghost" onClick={close}>Close</button>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
