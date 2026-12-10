"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { money } from "@/lib/domain/money";
import { Money } from "../money";
import { Popover } from "../popover";

/** Record payment as a dropdown: each choice opens the card page's payment form with it already picked. */
export function PayMenu({ cardId, due }: { cardId: string; due: { amount: number; month: string | null } }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const go = (pay: "full" | "partial") => { setOpen(false); router.push(`/accounts/${cardId}?pay=${pay}`); };
  return (
    <>
      <button ref={anchor} type="button" className="v-btn v-sm v-pri" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Record payment ▾</button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} label="Record payment" variant="list">
        <div className="v-menu" role="menu">
          {due.amount > 0 ? (
            <button type="button" role="menuitem" onClick={() => go("full")}>
              <b>Pay in full · <Money value={money(due.amount)} /></b>
              <span>{due.month ? `What is left on the ${due.month} statement.` : "Everything owed now."}</span>
            </button>
          ) : null}
          <button type="button" role="menuitem" onClick={() => go("partial")}><b>Pay partial</b><span>Type the amount yourself.</span></button>
        </div>
      </Popover>
    </>
  );
}

/**
 * How much to pay a card: "Pay in full" sends what is left of the last statement (or everything owed), "Pay partial" asks for the
 * amount. Either way the form gets it as `amount`.
 */
export function CardPayAmount({ due, partial = false }: { due: { amount: number; label: string }; partial?: boolean }) {
  const [mode, setMode] = useState<"full" | "part">(due.amount > 0 && !partial ? "full" : "part");
  return (
    <>
      {due.amount > 0 ? (
        <div className="v-seg v-fit" role="group" aria-label="How much">
          <button type="button" aria-pressed={mode === "full"} onClick={() => setMode("full")}>Pay in full</button>
          <button type="button" aria-pressed={mode === "part"} onClick={() => setMode("part")}>Pay partial</button>
        </div>
      ) : null}
      {mode === "full" && due.amount > 0 ? (
        <>
          <input type="hidden" name="amount" value={(due.amount / 100).toFixed(2)} />
          <div className="v-note v-row v-sp"><span>{due.label}</span><b className="v-num"><Money value={money(due.amount)} /></b></div>
        </>
      ) : (
        <label className="v-field">
          <span className="v-flab">Amount (₱)</span>
          <input name="amount" inputMode="decimal" autoComplete="off" required />
        </label>
      )}
    </>
  );
}
