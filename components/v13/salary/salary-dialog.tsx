"use client";

import { useEffect, useRef } from "react";
import { V13Icon } from "../icons";

/**
 * The pop-up for one thing on the Salary page: a centred modal (the default, for a tapped payslip line) or a panel from the right edge
 * (`side`, for one other payroll deduction). The close button is a plain round icon button.
 */
export function SalaryDialog({ open, onClose, title, sub, side = false, children }: { open: boolean; onClose: () => void; title: string; sub?: string; side?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`v-fdlg v-sdlg${side ? " v-sdside" : ""}`} aria-label={title} onClick={(e) => e.target === ref.current && onClose()} onClose={onClose}>
      {open ? (
        <div className="v-qa">
          <div className="v-grab" aria-hidden="true" />
          <div className="v-shh">
            <div className="v-grow">
              <h2>{title}</h2>
              {sub ? <div className="v-xs v-muted">{sub}</div> : null}
            </div>
            <button type="button" className="v-iconbtn v-s" onClick={onClose} aria-label="Close"><V13Icon name="x" /></button>
          </div>
          <div className="v-frm">{children}</div>
        </div>
      ) : null}
    </dialog>
  );
}
