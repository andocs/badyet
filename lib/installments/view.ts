import type { IsoDate } from '@/lib/domain/dates';
import { schedule } from '@/lib/domain/instalments';
import { money, parsePesos } from '@/lib/domain/money';
import { validateInstallment, type InstallmentInput } from './input';
import type { PlanRow } from './save';
import { summarizePlan, type PlanSummary } from './summary';

/** What the Loans screen shows, worked out once for the web and the phone. Money is centavos. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const COLORS = ['#4A7FE8', '#C08A12', '#12987A', '#7A3FB8', '#B83A86', '#0F7A95'];

/** "Jun 2027" from YYYY-MM or YYYY-MM-DD. */
export const monthText = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
/** "Dec 10", with the year when it is not this year's. */
export const dayText = (iso: string, today: string) =>
  `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}${iso.slice(0, 4) === today.slice(0, 4) ? '' : `, ${iso.slice(0, 4)}`}`;

const factsOf = (p: PlanRow) => ({ price: p.price, downPayment: p.down_payment, termCount: p.term_count, rateBp: p.rate_bp, firstDueOn: p.first_due_on });

export interface LoanView extends PlanSummary {
  plan: PlanRow;
  color: string;
  /** Number of payments. */
  count: number;
  /** Whole percent of the payments made; 100 only when done. */
  percent: number;
  paidAmount: number;
}

export function loanViews(plans: PlanRow[], today: string): LoanView[] {
  return plans.map((plan, i) => {
    const s = summarizePlan(factsOf(plan), today as IsoDate);
    const count = s.paid + s.remaining;
    return { ...s, plan, color: COLORS[i % COLORS.length]!, count, percent: Math.floor((s.paid / count) * 100), paidAmount: s.total - s.remainingAmount };
  });
}

export type LoanFilter = 'all' | 'card' | 'loan' | 'finished';

/** "All", "Card plans" and "Loans" are the ones still being paid; the paid-off ones are under "Finished". */
export function filterLoans(list: LoanView[], filter: LoanFilter): LoanView[] {
  if (filter === 'finished') return list.filter((x) => x.done);
  return list.filter((x) => !x.done && (filter === 'all' || x.plan.kind === filter));
}

export function filterOptions(list: LoanView[]): { value: LoanFilter; label: string }[] {
  return ([['all', 'All'], ['card', 'Card plans'], ['loan', 'Loans'], ['finished', 'Finished']] as const).map(([value, label]) => ({ value, label: `${label} ${filterLoans(list, value).length}` }));
}

/** The headline figures, over the loans still being paid. `debtFree` is YYYY-MM, or null when nothing is left. */
export function loanTotals(list: LoanView[]) {
  const active = filterLoans(list, 'all');
  return {
    owed: active.reduce((t, x) => t + x.remainingAmount, 0),
    monthly: active.reduce((t, x) => t + x.payment, 0),
    paid: active.reduce((t, x) => t + x.paidAmount, 0),
    debtFree: active.map((x) => x.endsOn).sort().at(-1) ?? null,
  };
}

const monthIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;

/** "When each one ends": a bar from this month to each last payment, on a scale that stops at the new year after the latest one. */
export function payoffTimeline(list: LoanView[], today: string) {
  const active = filterLoans(list, 'all').sort((a, b) => a.endsOn.localeCompare(b.endsOn));
  if (active.length === 0) return null;
  const endYear = Number(active[active.length - 1]!.endsOn.slice(0, 4)) + 1;
  const from = monthIndex(today);
  const span = endYear * 12 - from;
  return {
    endYear,
    rows: active.map((x) => ({ id: x.plan.id, name: x.plan.name, color: x.color, endsOn: x.endsOn, fraction: Math.min(1, Math.max(0, (monthIndex(x.endsOn) - from + 1) / span)) })),
  };
}

export interface ScheduleRow {
  seq: number;
  dueOn: string;
  amount: number;
  state: 'paid' | 'next' | 'upcoming';
}

/** The slice of the schedule worth showing: the last one paid, the next one, and two after it. */
export function scheduleRows(plan: PlanRow, today: string): ScheduleRow[] {
  const f = factsOf(plan);
  const rows = schedule({ price: money(f.price), downPayment: money(f.downPayment), termCount: f.termCount, rateBp: f.rateBp > 0 ? f.rateBp : null, firstDueOn: f.firstDueOn as IsoDate });
  const found = rows.findIndex((r) => r.dueOn > today);
  const next = found < 0 ? rows.length : found;
  return rows.slice(Math.max(0, next - 1), next + 3).map((r) => {
    const i = r.seq - 1;
    return { seq: r.seq, dueOn: r.dueOn, amount: r.amount, state: i < next ? 'paid' : i === next ? 'next' : 'upcoming' };
  });
}

/** What the new and edit form holds, as typed. `accountId` is "" when it is not tied to an account. */
export interface LoanDraft {
  id?: string;
  name: string;
  kind: 'card' | 'loan';
  price: string;
  down: string;
  months: number;
  rate: string;
  firstDueOn: string;
  cutoff: 'first' | 'second';
  accountId: string;
}

const pesos = (c: number) => (c / 100).toFixed(2);

export const blankDraft = (today: string): LoanDraft => ({ name: '', kind: 'card', price: '', down: '', months: 12, rate: '0', firstDueOn: today, cutoff: 'second', accountId: '' });

export const draftOf = (p: PlanRow): LoanDraft => ({
  id: p.id, name: p.name, kind: p.kind, price: pesos(p.price), down: p.down_payment > 0 ? pesos(p.down_payment) : '', months: p.term_count,
  rate: String(p.rate_bp / 100), firstDueOn: p.first_due_on, cutoff: p.cutoff, accountId: p.account_id ?? '',
});

/** The draft as the shared validator wants it; null while a typed figure cannot be read. */
export function draftInput(d: LoanDraft): InstallmentInput | null {
  const price = parsePesos(d.price);
  const down = d.down.trim() === '' ? 0 : parsePesos(d.down);
  const rate = d.rate.trim() === '' ? 0 : Number(d.rate);
  if (price === undefined || down === undefined || !Number.isFinite(rate)) return null;
  return { id: d.id, name: d.name, kind: d.kind, price, downPayment: down, termCount: d.months, rateBp: Math.round(rate * 100), firstDueOn: d.firstDueOn, cutoff: d.cutoff, accountId: d.accountId || null };
}

/** The live figures of the form. A missing name does not hold them back. */
export function previewDraft(d: LoanDraft, today: string): { ok: true; summary: PlanSummary } | { ok: false; error: string } {
  const input = draftInput(d);
  if (!input) return { ok: false, error: 'Enter the amounts as pesos, like 36,000.' };
  const v = validateInstallment({ ...input, name: 'Loan' });
  if (!v.ok) return v;
  return { ok: true, summary: summarizePlan(v.value, today as IsoDate) };
}
