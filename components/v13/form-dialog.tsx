"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { FormState } from "@/lib/form-state";
import { useConfirm, useToast } from "./feedback";
import { V13Icon } from "./icons";
import { Progress, SheetHead } from "./sheet";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

interface FormProps {
  title: string;
  action: Action;
  submitLabel: string;
  /** The line under the title. */
  sub?: string;
  icon?: React.ReactNode;
  color?: string;
  /** The toast after it saved. */
  done?: string;
  /** Set for slow, many-step saves: shows a progress modal with this title. */
  progress?: string;
  children: React.ReactNode;
}

/** A button that opens a small form in a sheet. The fields are passed in; the action is a server action. */
export function FormDialog({
  trigger,
  triggerClassName = "v-btn",
  defaultOpen = false,
  ...form
}: FormProps & {
  /** Open as soon as the page shows, for a link that goes straight to the form. */
  defaultOpen?: boolean;
  trigger: React.ReactNode;
  triggerClassName?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (defaultOpen && !dialog.current?.open) dialog.current?.showModal();
  }, [defaultOpen]);
  return (
    <>
      <button
        type="button"
        className={triggerClassName}
        onClick={() => {
          setRound((r) => r + 1);
          dialog.current?.showModal();
        }}
      >
        {trigger}
      </button>
      <dialog ref={dialog} className="v-fdlg" aria-label={form.title} onClick={(e) => e.target === dialog.current && !locked.current && dialog.current?.close()} onCancel={(e) => { if (locked.current) e.preventDefault(); }}>
        <DialogForm key={round} {...form} onLock={(v) => { locked.current = v; }} onClose={() => dialog.current?.close()} />
      </dialog>
    </>
  );
}

function DialogForm({ title, action, submitLabel, sub, icon = <V13Icon name="check" />, color, done = "Saved.", progress, onLock, onClose, children }: FormProps & { onLock: (locked: boolean) => void; onClose: () => void }) {
  const toast = useToast();
  // The toast is sent from inside the action, so it still shows when saving removes this dialog from the page.
  const [state, run, pending] = useActionState<FormState, FormData>(async (prev, fd) => {
    const result = await action(prev, fd);
    if (result.ok) toast(done);
    return result;
  }, {});
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
    onLock(pending);
  });
  useEffect(() => {
    if (state.ok) close.current();
  }, [state]);
  return (
    // Sent by hand rather than with `action=`, which would empty the fields after a failed save.
    <form className="v-qa" inert={pending} onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => run(fd)); }}>
      <div className="v-grab" aria-hidden="true" />
      <SheetHead icon={icon} color={color} title={title} sub={sub} onClose={onClose} />
      <div className="v-frm">
        {children}
        {state.error ? (
          <p className="v-flag v-bad" role="alert">
            {state.error}
          </p>
        ) : null}
        <button className="v-btn v-pri" type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : state.error ? "Try again" : submitLabel}
        </button>
      </div>
      {progress ? <Progress show={pending} title={progress} /> : null}
    </form>
  );
}

/** The receive-QR, big, for showing to the person paying you. The image URL is a short-lived signed link. */
export function QrViewer({ url, caption, children }: { url: string; caption: string; /** Replace and remove. */ children?: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="v-btn v-sm v-pri" onClick={() => dialog.current?.showModal()}>
        Show big
      </button>
      <dialog ref={dialog} className="v-qrdlg" aria-label="Receive QR" onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <div className="v-stack" style={{ alignItems: "center", textAlign: "center" }}>
          <b>Pay me on {caption}</b>
          <span className="v-xs">Show this to the person paying</span>
          <div className="v-qrimg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`Receive QR for ${caption}`} />
          </div>
          <div className="v-row v-wrap" style={{ justifyContent: "center", gap: 8 }}>
            <button type="button" className="v-btn v-pri" onClick={() => dialog.current?.close()}>
              Done
            </button>
            {children}
          </div>
        </div>
      </dialog>
    </>
  );
}

/** Removing the saved QR image: asks first, then removes. */
export function RemoveQr({ account, name, action }: { account: string; name: string; action: Action }) {
  const ask = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (!(await ask({ title: `Remove the QR for ${name}?`, goes: "The saved QR image", stays: "The account, its balance and history", confirmLabel: "Remove image", danger: true }))) return;
    setBusy(true);
    const fd = new FormData();
    fd.set("account", account);
    const r = await action({}, fd);
    setBusy(false);
    toast(r.error ?? "QR image removed.", r.error ? "bad" : "ok");
  };
  return (
    <button type="button" className="v-btn v-sm v-ghost" disabled={busy} aria-busy={busy} onClick={remove}>
      Remove
    </button>
  );
}
