"use client";

import { useState } from "react";
import { DatePicker } from "@/components/v13/pickers";

/** The day a spend target counts from, picked, and sent with the form. Empty = each billing period. */
export function TargetDate({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <div className="v-field">
      <span className="v-flab">Count the target from</span>
      <DatePicker label="Count the target from" value={value} onChange={setValue} placeholder="Each billing period" />
      <input type="hidden" name="targetSince" value={value} />
      {value ? <button type="button" className="v-btn v-sm v-ghost" onClick={() => setValue("")}>Use each billing period</button> : null}
    </div>
  );
}
