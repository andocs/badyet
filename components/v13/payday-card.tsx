"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { setNowCategories } from "@/app/(v13)/actions";

/** Choose which categories show under Planned vs spent. Saved to your account, so the phone shows the same. */
export function PanelPicker({ all, shown }: { all: { id: string; name: string }[]; shown: string[] | null }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Closes when you tap outside it or press Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(shown ?? all.map((c) => c.id)));
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      const ids = all.every((c) => picked.has(c.id)) ? null : [...picked];
      const r = await setNowCategories(ids);
      if (r.error) setError(r.error);
      else setOpen(false);
    });
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button type="button" className="v-btn v-sm" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>{open ? "Close" : "Choose"}</button>
      {open ? (
        <div className="v-card v-stack" role="dialog" aria-label="Choose what Planned vs spent shows" style={{ gap: 8, position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 30, width: "min(300px, 86vw)", maxHeight: "min(60vh, 420px)", overflow: "auto", boxShadow: "0 12px 30px rgba(0,0,0,.35)" }}>
          <div className="v-lbl">Show these categories</div>
          {all.map((c) => (
            <label key={c.id} className="v-row" style={{ gap: 10, minHeight: 36 }}>
              <input type="checkbox" checked={picked.has(c.id)} onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} />
              <span>{c.name}</span>
            </label>
          ))}
          {error ? <p className="v-flag v-bad" role="alert" style={{ margin: 0 }}>{error}</p> : null}
          <div className="v-row" style={{ gap: 8 }}>
            <button type="button" className="v-btn v-pri v-sm" disabled={busy || picked.size === 0} onClick={save}>Save</button>
            <button type="button" className="v-btn v-sm" onClick={() => setPicked(new Set(all.map((c) => c.id)))}>All</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
