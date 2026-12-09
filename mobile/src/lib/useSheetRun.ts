import { useState } from 'react';

export type Result = { ok: true } | { error: string };

/** Runs a save from a sheet: shows busy and the problem, and calls `onSaved(message)` when it worked. */
export function useSheetRun(onSaved: (message?: string) => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<Result>, message?: string) => {
    setBusy(true);
    setProblem(null);
    const r = await fn();
    setBusy(false);
    if ('error' in r) setProblem(r.error);
    else onSaved(message);
  };
  return { problem, setProblem, busy, run };
}
