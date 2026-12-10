import type { SupabaseClient } from '@supabase/supabase-js';
import { addMonths, type YearMonth } from '@/lib/domain/dates';
import { changedKeys, editKey, removeMonthEdits, saveMonthEdits, strandedEdits, type BuilderLayout } from '@/lib/pay/month-edits';
import { templateFor, type PayslipLineSpec } from '@/lib/engine/payslip';
import type { PayCutoff } from '@/lib/engine/types';
import type { SalaryInput } from '@/lib/salary/view';
import { saveTemplates } from '~/lib/salaryEvents';

export type Result = { ok: true } | { error: string };
export type Layout = Record<PayCutoff, PayslipLineSpec[]>;

/** The layout in force for a month: a copy of each cutoff's lines, in order. */
export const layoutAt = (input: SalaryInput, month: YearMonth): Layout => ({
  first: templateFor(input.templates, 'first', month).lines.map((l) => ({ ...l })),
  second: templateFor(input.templates, 'second', month).lines.map((l) => ({ ...l })),
});

const lineRows = (lines: readonly PayslipLineSpec[]) => lines.map((d) => ({ kind: d.kind, label: d.label, source: d.source, shareBp: d.shareBp ?? null, amountOverride: d.amountOverride ?? null, ...(d.taxable ? { taxable: true } : {}) }));
const asEdit = (e: { cutoff: PayCutoff; source: string; label: string }) => ({ cutoff: e.cutoff, source: e.source, label: e.label });

/** Saves a layout from a month on, clearing one-month amounts that the new layout would hide (same steps as the web builder). */
export async function saveFromMonth(supabase: SupabaseClient, input: SalaryInput, month: YearMonth, next: Layout): Promise<Result> {
  const saved = layoutAt(input, month) as BuilderLayout;
  const changed = changedKeys(saved, next);
  const edits = input.settings.monthEdits ?? [];
  const stale = [...edits.filter((e) => e.month === month && changed.has(editKey(e))), ...strandedEdits(edits, month, saved, changed)];
  if (stale.length > 0) {
    const r = await removeMonthEdits(supabase, { month, lines: stale.map(asEdit) });
    if ('error' in r) return r;
  }
  return saveTemplates(supabase, { month, first: lineRows(next.first), second: lineRows(next.second) });
}

/** A layout for this month only: saved from the month, with the old layout put back from the next month (unless one is saved there). */
export async function saveLayoutForMonth(supabase: SupabaseClient, input: SalaryInput, month: YearMonth, next: Layout): Promise<Result> {
  const after = addMonths(month, 1);
  const old = layoutAt(input, month);
  const r = await saveFromMonth(supabase, input, month, next);
  if ('error' in r) return r;
  if (input.templates.some((t) => t.effectiveMonth === after)) return r;
  return saveTemplates(supabase, { month: after, first: lineRows(old.first), second: lineRows(old.second) });
}

/**
 * One line's typed amount for this month only. Typing the amount the layout already has (or clearing the box on a line the layout
 * leaves calculated) takes the one-month change away.
 */
export async function saveLineAmountForMonth(
  supabase: SupabaseClient,
  input: SalaryInput,
  month: YearMonth,
  line: { cutoff: PayCutoff; source: string; label: string },
  amount: number | null,
  layoutAmount: number | null,
): Promise<Result> {
  if (amount === layoutAmount) return removeMonthEdits(supabase, { month, lines: [asEdit(line)] });
  return saveMonthEdits(supabase, { month, edits: [{ cutoff: line.cutoff, source: line.source, label: line.label, amount }] });
}

/** An allowance's amount (centavos). The cutoff and tax switch go through setAllowance. */
export async function setAllowanceAmount(supabase: SupabaseClient, id: string, amount: number): Promise<Result> {
  if (!Number.isInteger(amount) || amount <= 0) return { error: 'Enter an amount above zero.' };
  const { error } = await supabase.from('allowances').update({ amount }).eq('id', id);
  return error ? { error: 'Could not save that. Try again.' } : { ok: true };
}

/** Moves an event to another month (YYYY-MM). */
export async function setEventMonth(supabase: SupabaseClient, id: string, month: string): Promise<Result> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { error: 'Pick a month.' };
  const { error } = await supabase.from('salary_events').update({ effective_month: `${month}-01` }).eq('id', id);
  return error ? { error: 'Could not save that. Try again.' } : { ok: true };
}
