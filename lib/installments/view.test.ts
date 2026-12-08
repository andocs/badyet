import { describe, expect, it } from 'vitest';
import type { PlanRow } from './save';
import { blankDraft, dayText, draftInput, draftOf, filterLoans, filterOptions, loanTotals, loanViews, payoffTimeline, previewDraft, scheduleRows } from './view';

const TODAY = '2026-12-08';
const plan = (over: Partial<PlanRow>): PlanRow => ({
  id: 'a', name: 'Phone', kind: 'card', price: 3_000_000, down_payment: 0, term_count: 12, rate_bp: 0, first_due_on: '2026-07-10', cutoff: 'first', account_id: null, ...over,
});
const phone = plan({});
const car = plan({ id: 'b', name: 'Car', kind: 'loan', price: 11_400_000, term_count: 24, first_due_on: '2026-04-10' });
const old = plan({ id: 'c', name: 'TV', price: 200_000, term_count: 2, first_due_on: '2025-01-10' });
const list = loanViews([phone, car, old], TODAY);

describe('loan figures', () => {
  it('works out progress, next date and amounts', () => {
    expect(list[0]).toMatchObject({ paid: 5, count: 12, percent: 41, nextDue: '2026-12-10', payment: 250_000, paidAmount: 1_250_000, remainingAmount: 1_750_000 });
    expect(list[2]).toMatchObject({ done: true, percent: 100, nextDue: null });
  });
  it('totals only what is still being paid', () => {
    expect(loanTotals(list)).toEqual({ owed: 1_750_000 + 7_600_000, monthly: 250_000 + 475_000, paid: 1_250_000 + 3_800_000, debtFree: '2028-03' });
    expect(loanTotals([])).toEqual({ owed: 0, monthly: 0, paid: 0, debtFree: null });
  });
  it('filters by kind and finished', () => {
    expect(filterLoans(list, 'all').map((x) => x.plan.id)).toEqual(['a', 'b']);
    expect(filterLoans(list, 'loan').map((x) => x.plan.id)).toEqual(['b']);
    expect(filterLoans(list, 'finished').map((x) => x.plan.id)).toEqual(['c']);
    expect(filterOptions(list).map((o) => o.label)).toEqual(['All 2', 'Card plans 1', 'Loans 1', 'Finished 1']);
  });
  it('lays out when each one ends', () => {
    const t = payoffTimeline(list, TODAY)!;
    expect(t.endYear).toBe(2029);
    expect(t.rows.map((r) => r.endsOn)).toEqual(['2027-06', '2028-03']);
    expect(t.rows[0]!.fraction).toBeCloseTo(7 / 25);
    expect(payoffTimeline(filterLoans(list, 'finished'), TODAY)).toBeNull();
  });
});

describe('scheduleRows', () => {
  it('shows the last paid, the next and two upcoming', () => {
    expect(scheduleRows(phone, TODAY).map((r) => [r.seq, r.dueOn, r.state])).toEqual([[5, '2026-11-10', 'paid'], [6, '2026-12-10', 'next'], [7, '2027-01-10', 'upcoming'], [8, '2027-02-10', 'upcoming']]);
  });
  it('handles a loan not started and a finished one', () => {
    expect(scheduleRows(phone, '2026-01-01').map((r) => r.state)).toEqual(['next', 'upcoming', 'upcoming']);
    expect(scheduleRows(old, TODAY).map((r) => [r.seq, r.state])).toEqual([[2, 'paid']]);
  });
  it('writes dates with the year only when it differs', () => {
    expect(dayText('2026-12-10', TODAY)).toBe('Dec 10');
    expect(dayText('2027-01-10', TODAY)).toBe('Jan 10, 2027');
  });
});

describe('the form', () => {
  it('gives live figures before there is a name', () => {
    expect(previewDraft({ ...blankDraft(TODAY), price: '36,000' }, TODAY)).toMatchObject({ ok: true, summary: { payment: 300_000, interest: 0, endsOn: '2027-11' } });
    expect(previewDraft({ ...blankDraft(TODAY), price: 'abc' }, TODAY)).toMatchObject({ ok: false, error: expect.stringMatching(/pesos/) });
    expect(previewDraft({ ...blankDraft(TODAY), price: '100', down: '100' }, TODAY)).toMatchObject({ ok: false, error: expect.stringMatching(/less than/) });
  });
  it('round-trips a saved loan', () => {
    expect(draftInput(draftOf(car))).toMatchObject({ id: 'b', price: 11_400_000, downPayment: 0, termCount: 24, accountId: null });
  });
});
