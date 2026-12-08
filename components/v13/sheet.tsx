"use client";

import { useEffect, useRef } from "react";
import { V13Icon } from "./icons";

/** The top of a pop-up: a round icon, the title with a line under it, and the close button. */
export function SheetHead({ icon, color = "var(--accent)", title, titleId, sub, onClose }: { icon: React.ReactNode; color?: string; title: React.ReactNode; titleId?: string; sub?: React.ReactNode; onClose?: () => void }) {
  return (
    <div className="v-shh">
      <span className="v-shi" style={{ background: color }} aria-hidden="true">{icon}</span>
      <div className="v-grow">
        <h2 id={titleId}>{title}</h2>
        {sub ? <div className="v-xs v-muted">{sub}</div> : null}
      </div>
      {onClose ? <button type="button" className="v-iconbtn v-s" onClick={onClose} aria-label="Close"><V13Icon name="x" /></button> : null}
    </div>
  );
}

/** The dark band for the one figure a pop-up is about. Pass an input as children to type the figure in it. */
export function Band({ label, value, sub, children }: { label: string; value?: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <label className="v-band">
      <span className="v-bk">{label}</span>
      {children ?? <span className="v-bv num">{value}</span>}
      {sub ? <span className="v-bs">{sub}</span> : null}
    </label>
  );
}

/** For actions that write many rows: a modal that cannot be dismissed while they run. */
export function Progress({ show, title }: { show: boolean; title: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (show && !d.open) d.showModal();
    if (!show && d.open) d.close();
  }, [show]);
  return (
    <dialog ref={ref} className="v-fdlg v-prog" aria-label={title} onCancel={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      {show ? (
        <div className="v-qa" role="status">
          <span className="v-spin" aria-hidden="true" />
          <b>{title}</b>
          <span className="v-xs v-muted">Keep this open until it finishes.</span>
        </div>
      ) : null}
    </dialog>
  );
}
