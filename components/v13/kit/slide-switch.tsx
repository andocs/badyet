"use client";

import { useRef } from "react";

export interface SlideOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
}

/** Two to four choices with a sliding highlight. A radio group: arrow keys move the choice. With `name` it is sent with a form. */
export function SlideSwitch({ options, value, onChange, label, name }: { options: SlideOption[]; value: string; onChange: (value: string) => void; label: string; name?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const at = options.findIndex((o) => o.value === value);
  const move = (e: React.KeyboardEvent) => {
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const next = (Math.max(0, at) + by + options.length) % options.length;
    box.current?.querySelectorAll("button")[next]?.focus();
    onChange(options[next]!.value);
  };
  return (
    <div ref={box} className="v-slide" role="radiogroup" aria-label={label} onKeyDown={move} style={{ "--n": options.length, "--at": Math.max(0, at) } as React.CSSProperties}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      {at >= 0 ? <i aria-hidden="true" /> : null}
      {options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-checked={i === at} tabIndex={i === Math.max(0, at) ? 0 : -1} onClick={() => onChange(o.value)}>
          {o.icon ? <span aria-hidden="true">{o.icon}</span> : null}
          {o.label}
        </button>
      ))}
    </div>
  );
}
