"use client";

import { useState } from "react";
import { money } from "@/lib/domain/money";
import { Money } from "../money";

/**
 * How much to pay a card: "Pay in full" sends what is left of the last statement (or everything owed), "Pay partial" asks for the
 * amount. Either way the form gets it as `amount`.
 */
export function CardPayAmount({ due }: { due: { amount: number; label: string } }) {
  const [mode, setMode] = useState<"full" | "part">(due.amount > 0 ? "full" : "part");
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
