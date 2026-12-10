import type { PayCutoff } from '@/lib/engine/types';
import type { BuilderLayout, BuilderLine, EditChange } from '@/lib/pay/month-edits';

/**
 * "Save payslip": what one cutoff's changes save, either for this month only or from this month on. The web and the phone share this,
 * so both mean the same thing. `saved` is the layout in force, `now` the one on screen, `pending` the changes that only ever belong
 * to one month (amounts on lines the layout does not hold).
 */
const other = (c: PayCutoff): PayCutoff => (c === 'first' ? 'second' : 'first');
const same = (a: BuilderLine) => (b: BuilderLine) => a.source === b.source && (a.source !== 'custom' || a.label === b.label);
const shape = (lines: readonly BuilderLine[]) => JSON.stringify(lines.map((l) => [l.kind, l.source, l.label, l.shareBp ?? null, l.amountOverride ?? null, l.taxable === true]));

export function isDirty(saved: BuilderLayout, now: BuilderLayout, pending: readonly EditChange[], cutoff: PayCutoff): boolean {
  return shape(saved[cutoff]) !== shape(now[cutoff]) || pending.some((p) => p.cutoff === cutoff);
}

/** This month only: changed amounts, and added lines as lines of this month. Moving or removing a line cannot be for one month. */
export function monthSave(saved: BuilderLayout, now: BuilderLayout, pending: readonly EditChange[], cutoff: PayCutoff): { edits: EditChange[] } | { error: string } {
  const cannot = { error: 'Moving or removing a line is saved from this month on.' };
  if (saved[cutoff].some((l) => !now[cutoff].some(same(l)))) return cannot;
  const edits: EditChange[] = [];
  for (const l of now[cutoff]) {
    const was = saved[cutoff].find(same(l));
    if (!was) {
      if (l.source !== 'custom' || saved[other(cutoff)].some(same(l))) return cannot;
      edits.push({ cutoff, source: 'extra', label: l.label, amount: l.amountOverride ?? 0, kind: l.kind, taxable: l.kind === 'earning' && l.taxable === true });
    } else if ((was.amountOverride ?? null) !== (l.amountOverride ?? null)) {
      edits.push({ cutoff, source: l.source as EditChange['source'], label: l.label, amount: l.amountOverride ?? null });
    }
  }
  edits.push(...pending.filter((p) => p.cutoff === cutoff));
  return edits.length > 0 ? { edits } : { error: 'Nothing has changed on this payslip.' };
}

/**
 * From this month on: the layout to save. The other cutoff keeps its saved lines, unless a line was moved between the two.
 * `moved` tells the caller both cutoffs went in.
 */
export function fromSave(saved: BuilderLayout, now: BuilderLayout, cutoff: PayCutoff): { layout: BuilderLayout; moved: boolean } {
  const o = other(cutoff);
  const crossed = (to: PayCutoff, from: PayCutoff) => now[to].some((l) => !saved[to].some(same(l)) && saved[from].some(same(l)));
  const moved = crossed(o, cutoff) || crossed(cutoff, o);
  const layout = { [cutoff]: now[cutoff], [o]: moved ? now[o] : saved[o] } as BuilderLayout;
  return { layout, moved };
}
