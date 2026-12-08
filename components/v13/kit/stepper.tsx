"use client";

import { useState } from "react";

/** A count or percentage with minus and plus; the number rolls the way it moved. With `name` it is sent with a form. */
export function Stepper({ value, onChange, min = 0, max = Number.MAX_SAFE_INTEGER, label, suffix = "", name }: { value: number; onChange: (value: number) => void; min?: number; max?: number; label: string; suffix?: string; name?: string }) {
  const [dir, setDir] = useState("");
  const step = (by: number) => {
    setDir(by > 0 ? "v-up" : "v-down");
    onChange(Math.min(max, Math.max(min, value + by)));
  };
  return (
    <div className="v-stp" role="group" aria-label={label}>
      <span className="v-kitlab">{label}</span>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <div className="v-stpc">
        <button type="button" aria-label={`Less: ${label}`} disabled={value <= min} onClick={() => step(-1)}>−</button>
        <output className="v-stpn" aria-live="polite">
          <span key={value} className={dir}>{value}{suffix}</span>
        </output>
        <button type="button" aria-label={`More: ${label}`} disabled={value >= max} onClick={() => step(1)}>+</button>
      </div>
    </div>
  );
}
