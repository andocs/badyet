"use client";

import { useId, useRef } from "react";
import { parsePesos } from "@/lib/domain/money";

/** A peso amount that is checked as you type: a tick when it reads as an amount, a shake and the reason when it does not. */
export function AmountField({ label, value, onChange, name }: { label: string; value: string; onChange: (value: string) => void; name?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const msgId = useId();
  const filled = value.trim() !== "";
  const bad = filled && parsePesos(value) === undefined;
  const type = (next: string) => {
    onChange(next);
    if (next.trim() && parsePesos(next) === undefined && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      box.current?.animate([0, -6, 6, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 350 });
    }
  };
  return (
    <div ref={box} className={`v-amt${bad ? " v-bad" : filled ? " v-ok" : ""}`}>
      <label className="v-field">
        <span className="v-flab">{label}</span>
        <input name={name} value={value} inputMode="decimal" autoComplete="off" aria-invalid={bad} aria-describedby={msgId} onChange={(e) => type(e.target.value)} />
        <span className="v-tick" aria-hidden="true">✓</span>
      </label>
      <span id={msgId} className="v-amtmsg" role="status">{bad ? "Numbers only" : ""}</span>
    </div>
  );
}
