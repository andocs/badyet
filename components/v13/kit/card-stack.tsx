"use client";

import { useRef, useState } from "react";

export interface StackAccount {
  id: string;
  name: string;
  kind: string;
  color: string;
  balanceText: string;
}

/**
 * Choosing an account: the chosen card sits over two peeking ones; tapping fans them all out. With `noneLabel` there is also a
 * "no account" card, whose value is "". With `name` the choice is sent with a form.
 */
export function CardStack({ accounts, value, onChange, label, noneLabel, name }: { accounts: StackAccount[]; value: string | null; onChange: (value: string) => void; label: string; noneLabel?: string; name?: string }) {
  const [fan, setFan] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const list: StackAccount[] = noneLabel ? [{ id: "", name: noneLabel, kind: "", color: "#4A5568", balanceText: "" }, ...accounts] : accounts;
  const on = Math.max(0, list.findIndex((a) => a.id === (value ?? "")));
  // The chosen card is always on top, fanned out or stacked; the rest follow in their usual order.
  const order = [on, ...list.map((_, i) => i).filter((i) => i !== on)];

  const pick = (i: number) => {
    if (!fan) return setFan(true);
    setFan(false);
    box.current?.querySelectorAll("button")[i]?.focus();
    if (list[i]!.id !== value) onChange(list[i]!.id);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (!fan) return;
    if (e.key === "Escape") {
      e.preventDefault(); // keeps a surrounding dialog open
      setFan(false);
      box.current?.querySelectorAll("button")[on]?.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const cards = [...(box.current?.querySelectorAll("button") ?? [])];
    const at = cards.indexOf(document.activeElement as HTMLButtonElement);
    cards[Math.min(cards.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
  };

  return (
    <div className="v-cs" role="group" aria-label={label}>
      <span className="v-kitlab">{label}</span>
      {name ? <input type="hidden" name={name} value={value ?? ""} /> : null}
      <div ref={box} className={`v-csbox${fan ? " v-fan" : ""}`} onKeyDown={keys} style={{ height: fan ? (list.length - 1) * 48 + 64 : 64 + Math.min(list.length - 1, 2) * 11 }}>
        {list.map((a, i) => {
          const pos = order.indexOf(i);
          const front = !fan && pos === 0;
          return (
            <button
              key={a.id}
              type="button"
              aria-pressed={fan ? i === on : undefined}
              aria-expanded={front ? false : undefined}
              aria-hidden={!fan && !front ? true : undefined}
              tabIndex={fan || front ? 0 : -1}
              onClick={() => pick(i)}
              style={{ background: a.color, zIndex: fan ? pos + 1 : list.length - pos, "--y": `${fan ? pos * 48 : Math.min(pos, 2) * 10}px`, "--s": fan ? 1 : 1 - Math.min(pos, 2) * 0.035 } as React.CSSProperties}
            >
              <span><b>{a.name}</b><small>{a.kind}</small></span>
              <span>{a.balanceText}</span>
            </button>
          );
        })}
      </div>
      <div className="v-cshint" aria-live="polite">{fan ? "Tap one to take it out" : "Tap to see all your accounts"}</div>
    </div>
  );
}
