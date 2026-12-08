import { isoDate } from "@/lib/domain/dates";
import { formatPesos, money, parsePesos } from "@/lib/domain/money";
import { splitDue, type SplitRow } from "@/lib/lending/split";
import { todayManila } from "@/lib/plans/validate";
import { billOutcome, splitShares, type Bill, type FeeHow, type SplitMode, type SplitResult } from "./engine";

/**
 * The bill splitter's form, as typed, and how it becomes an engine Bill and what gets saved. Shared by the web and the phone.
 * The first person is always you.
 */
export interface DraftPerson {
  id: string;
  name: string;
  senior: boolean;
  shares: number;
  percent: string;
  amount: string;
  /** What they put in at the table (not used for you: yours is what is left). */
  paid: string;
}

export interface DraftItem {
  name: string;
  /** Price of one, as typed. */
  price: string;
  qty: number;
  /** Person id to portions. */
  who: Record<string, number>;
}

export interface DraftDiscount {
  label: string;
  type: "pct" | "amt";
  value: string;
  /** "all", or a person id. */
  scope: string;
}

export interface BillDraft {
  mode: SplitMode;
  people: DraftPerson[];
  items: DraftItem[];
  discounts: DraftDiscount[];
  serviceType: "pct" | "amt";
  servicePercent: number;
  serviceAmount: string;
  serviceOn: "before" | "after";
  delivery: string;
  deliveryHow: FeeHow;
  tip: string;
  tipHow: FeeHow;
  round: boolean;
  /** YYYY-MM-DD you expect to be paid back. */
  dueOn: string;
}

export type DraftCheck = { ok: true; paidByYou: number; rows: SplitRow[]; dueOn: string } | { error: string };

/** You and up to this many others. */
export const MAX_OTHERS = 20;

const person = (id: string, name: string): DraftPerson => ({ id, name, senior: false, shares: 1, percent: "", amount: "", paid: "" });

export const newItem = (): DraftItem => ({ name: "", price: "", qty: 1, who: {} });

export function newDraft(today: string = todayManila()): BillDraft {
  return {
    mode: "equal",
    people: [person("p1", "You"), person("p2", "Guest 1")],
    items: [newItem()],
    discounts: [],
    serviceType: "pct",
    servicePercent: 0,
    serviceAmount: "",
    serviceOn: "after",
    delivery: "",
    deliveryHow: "equal",
    tip: "",
    tipHow: "proportional",
    round: true,
    dueOn: splitDue(isoDate(today)),
  };
}

export function addPerson(draft: BillDraft, name?: string): BillDraft {
  if (draft.people.length > MAX_OTHERS) return draft;
  const next = Math.max(0, ...draft.people.map((p) => Number(p.id.slice(1)) || 0)) + 1;
  return { ...draft, people: [...draft.people, person(`p${next}`, name ?? `Guest ${draft.people.length}`)] };
}

/** Removes someone, their portions, and gives their discounts back to the whole bill. You cannot be removed. */
export function removePerson(draft: BillDraft, id: string): BillDraft {
  if (id === draft.people[0]?.id) return draft;
  return {
    ...draft,
    people: draft.people.filter((p) => p.id !== id),
    items: draft.items.map((it) => ({ ...it, who: Object.fromEntries(Object.entries(it.who).filter(([k]) => k !== id)) })),
    discounts: draft.discounts.map((d) => (d.scope === id ? { ...d, scope: "all" } : d)),
  };
}

const cents = (text: string): number => Math.max(0, parsePesos(text.trim()) ?? 0);
const percentOf = (text: string): number => Math.max(0, Number(text.trim()) || 0);

/** The engine's bill. Outside "By item" the typed amount is the whole bill, so no charges or discounts are added to it. */
export function toBill(draft: BillDraft, totalCentavos: number): Bill {
  const itemised = draft.mode === "items";
  return {
    mode: draft.mode,
    subtotal: totalCentavos,
    people: draft.people.map((p) => ({ id: p.id, name: p.name.trim(), senior: itemised && p.senior, shares: p.shares, percent: percentOf(p.percent), amount: cents(p.amount), paid: cents(p.paid) })),
    items: itemised ? draft.items.map((it) => ({ name: it.name.trim(), price: cents(it.price), qty: it.qty, who: it.who })) : [],
    discounts: itemised ? draft.discounts.map((d) => ({ label: d.label, type: d.type, value: d.type === "pct" ? Math.min(100, percentOf(d.value)) : cents(d.value), scope: d.scope })) : [],
    service: !itemised ? { type: "amt", amount: 0 } : draft.serviceType === "pct" ? { type: "pct", percent: draft.servicePercent, on: draft.serviceOn } : { type: "amt", amount: cents(draft.serviceAmount) },
    delivery: { amount: itemised ? cents(draft.delivery) : 0, how: draft.deliveryHow },
    tip: { amount: itemised ? cents(draft.tip) : 0, how: draft.tipHow },
    round: draft.round,
  };
}

/** The shares, plus what saving records: your spending and what others owe you. */
export function preview(draft: BillDraft, totalCentavos: number): { result: SplitResult; spending: number; owed: number } {
  const result = splitShares(toBill(draft, totalCentavos));
  const owed = billOutcome(result).owedToYou.reduce((s, x) => s + x.amount, 0);
  return { result, owed, spending: result.people[0]!.paid - owed };
}

const peso = (c: number) => formatPesos(money(Math.abs(c)));

function badAmounts(draft: BillDraft): boolean {
  const amounts = [...draft.people.slice(1).map((p) => p.paid)];
  const percents: string[] = [];
  if (draft.mode === "amount") amounts.push(...draft.people.map((p) => p.amount));
  if (draft.mode === "percent") percents.push(...draft.people.map((p) => p.percent));
  if (draft.mode === "items") {
    amounts.push(...draft.items.map((i) => i.price), draft.delivery, draft.tip);
    if (draft.serviceType === "amt") amounts.push(draft.serviceAmount);
    for (const d of draft.discounts) (d.type === "pct" ? percents : amounts).push(d.value);
  }
  return amounts.some((t) => t.trim() !== "" && !((parsePesos(t.trim()) ?? -1) >= 0)) || percents.some((t) => t.trim() !== "" && !(Number(t.trim()) >= 0));
}

/**
 * Checks the whole split before anything is written. Gives what to record as your expense (what you paid) and the shares to file
 * as owed to you (empty when no one owes you: people you owe are shown, never tracked).
 */
export function checkDraft(draft: BillDraft, totalCentavos: number, today: string = todayManila()): DraftCheck {
  if (!Number.isInteger(totalCentavos) || totalCentavos <= 0) return { error: "Enter an amount above zero, like 250 or 1,250.50." };
  if (draft.people.length < 2) return { error: "Add at least one person to split with." };
  if (draft.people.length > MAX_OTHERS + 1) return { error: `Split with ${MAX_OTHERS} people at most.` };
  if (draft.people.slice(1).some((p) => !p.name.trim())) return { error: "Name each person you are splitting with." };
  if (badAmounts(draft)) return { error: "Check the amounts in the split: use numbers like 500 or 1,250.50." };

  const { result } = preview(draft, totalCentavos);
  if (result.unassigned !== 0) return { error: `${peso(result.unassigned)} ${result.unassigned > 0 ? "is not assigned to anyone" : "too much is assigned"}.` };
  if (draft.mode === "items" && result.total !== totalCentavos) return { error: `Items and charges come to ${peso(result.total)}; the amount above is ${peso(totalCentavos)}.` };
  const paidByYou = result.people[0]!.paid;
  if (paidByYou <= 0) return { error: "You paid nothing on this bill, so there is nothing to record." };
  const { mine, owedToYou } = billOutcome(result);
  const rows = owedToYou.map((o) => ({ name: o.borrower, amount: (o.amount / 100).toFixed(2) }));
  if (rows.length > 0) {
    if (mine <= 0) return { error: "Their shares must add up to less than the bill. If none of it was yours, file it as Lending." };
    let due: string;
    try {
      due = isoDate(draft.dueOn);
    } catch {
      return { error: "Pick the day you expect to be paid back." };
    }
    if (due < today) return { error: "Pick the day you expect to be paid back (today or later)." };
  }
  return { ok: true, paidByYou, rows, dueOn: draft.dueOn };
}

/** The text "Copy summary" puts on the clipboard. */
export function summaryText(draft: BillDraft, totalCentavos: number): string {
  const { result } = preview(draft, totalCentavos);
  const name = (id: string) => (id === draft.people[0]!.id ? "me" : result.people.find((p) => p.id === id)!.name);
  return [
    `Bill: ${peso(result.total)}`,
    ...result.people.map((p, i) => `${i ? p.name : "Me"}: ${peso(p.owes)}`),
    ...result.settle.map((t) => `${name(t.from)} pays ${name(t.to)} ${peso(t.amount)}`),
  ].join("\n");
}
