/**
 * Bill splitting. Every amount is integer centavos. The first person is always you.
 * Order of working: each share, then senior or PWD, then discounts, then service charge, fees and tip.
 */
export type SplitMode = "equal" | "items" | "shares" | "percent" | "amount";
export type FeeHow = "equal" | "proportional";

export interface BillPerson {
  id: string;
  name: string;
  /** Senior or PWD: their own share is VAT exempt, then 20% off what is left. */
  senior?: boolean;
  shares?: number;
  percent?: number;
  amount?: number;
  /** What they put in at the table. Yours is whatever is left. */
  paid?: number;
}

export interface BillItem {
  name: string;
  /** Price of one. */
  price: number;
  qty: number;
  /** Person id to portions. */
  who: Record<string, number>;
}

export interface BillDiscount {
  label: string;
  type: "pct" | "amt";
  /** Percent, or centavos. */
  value: number;
  /** "all", or a person id. */
  scope: string;
}

export interface Bill {
  mode: SplitMode;
  people: BillPerson[];
  items: BillItem[];
  /** The bill for the modes that do not use items. */
  subtotal: number;
  discounts: BillDiscount[];
  service: { type: "pct"; percent: number; on: "before" | "after" } | { type: "amt"; amount: number };
  delivery: { amount: number; how: FeeHow };
  tip: { amount: number; how: FeeHow };
  /** Others pay whole pesos; you take the odd centavos. */
  round: boolean;
}

export interface PersonShare {
  id: string;
  name: string;
  lines: { name: string; amount: number }[];
  base: number;
  vatExempt: number;
  senior: number;
  discount: number;
  service: number;
  delivery: number;
  tip: number;
  owes: number;
  paid: number;
}

export interface SplitResult {
  people: PersonShare[];
  total: number;
  /** Money no one has been given yet (negative: too much has). */
  unassigned: number;
  settle: { from: string; to: string; amount: number }[];
}

/** Splits `total` in proportion to `weights`, losing no centavo. */
export function allocate(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const out = weights.map((w) => Math.floor((total * w) / sum));
  let left = total - out.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0; i = (i + 1) % out.length) {
    if (weights[i]! > 0) {
      out[i]! += 1;
      left -= 1;
    }
  }
  return out;
}

const sumOf = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

export function splitShares(bill: Bill): SplitResult {
  const { people } = bill;
  const ids = people.map((p) => p.id);
  const base = people.map(() => 0);
  const lines: PersonShare["lines"][] = people.map(() => []);
  let unassigned = 0;

  if (bill.mode === "items") {
    for (const item of bill.items) {
      const total = item.price * item.qty;
      const weights = ids.map((id) => item.who[id] ?? 0);
      if (!weights.some(Boolean)) {
        unassigned += total;
        continue;
      }
      allocate(total, weights).forEach((amount, i) => {
        base[i]! += amount;
        if (amount) lines[i]!.push({ name: item.name || "Item", amount });
      });
    }
  } else {
    const total = bill.subtotal;
    if (bill.mode === "equal") allocate(total, ids.map(() => 1)).forEach((v, i) => (base[i] = v));
    if (bill.mode === "shares") allocate(total, people.map((p) => p.shares ?? 1)).forEach((v, i) => (base[i] = v));
    if (bill.mode === "percent") people.forEach((p, i) => (base[i] = Math.round((total * (p.percent ?? 0)) / 100)));
    if (bill.mode === "amount") people.forEach((p, i) => (base[i] = p.amount ?? 0));
    unassigned = total - sumOf(base);
  }

  const vatExempt = base.map((v, i) => (people[i]!.senior ? v - Math.round(v / 1.12) : 0));
  const senior = base.map((v, i) => (people[i]!.senior ? Math.round((v - vatExempt[i]!) * 0.2) : 0));
  const net = base.map((v, i) => v - vatExempt[i]! - senior[i]!);

  const discount = ids.map(() => 0);
  for (const d of bill.discounts) {
    const left = net.map((v, i) => v - discount[i]!);
    const scope = d.scope === "all" ? left : left.map((v, i) => (ids[i] === d.scope ? v : 0));
    const pool = sumOf(scope);
    const amount = Math.max(0, Math.min(pool, d.type === "pct" ? Math.round((pool * d.value) / 100) : d.value));
    allocate(amount, scope).forEach((v, i) => (discount[i]! += v));
  }
  const after = net.map((v, i) => v - discount[i]!);

  const rule = bill.service;
  const serviceBase = rule.type === "pct" && rule.on === "before" ? base.map((v, i) => v - vatExempt[i]!) : after;
  const serviceTotal = rule.type === "amt" ? rule.amount : Math.round((sumOf(serviceBase) * rule.percent) / 100);
  const service = allocate(serviceTotal, serviceBase);
  const fee = (f: { amount: number; how: FeeHow }) => allocate(f.amount, f.how === "equal" ? ids.map(() => 1) : after);
  const delivery = fee(bill.delivery);
  const tip = fee(bill.tip);

  const exact = after.map((v, i) => v + service[i]! + delivery[i]! + tip[i]!);
  const total = sumOf(exact);
  const owes = exact.map((v) => (bill.round ? Math.round(v / 100) * 100 : v));
  if (owes.length) owes[0] = total - sumOf(owes.slice(1));

  const paid = people.map((p) => p.paid ?? 0);
  if (paid.length) paid[0] = total - sumOf(paid.slice(1));

  const left = paid.map((v, i) => v - owes[i]!);
  const settle: SplitResult["settle"] = [];
  for (let guard = 0; guard < people.length * 2; guard += 1) {
    const from = left.indexOf(Math.min(...left));
    const to = left.indexOf(Math.max(...left));
    const amount = Math.min(-left[from]!, left[to]!);
    if (!(amount > 0)) break;
    settle.push({ from: ids[from]!, to: ids[to]!, amount });
    left[from]! += amount;
    left[to]! -= amount;
  }

  return {
    people: people.map((p, i) => ({
      id: p.id, name: p.name, lines: lines[i]!, base: base[i]!, vatExempt: vatExempt[i]!, senior: senior[i]!, discount: discount[i]!,
      service: service[i]!, delivery: delivery[i]!, tip: tip[i]!, owes: owes[i]!, paid: paid[i]!,
    })),
    total,
    unassigned,
    settle,
  };
}

/** What you record: your share as spending, and what each person owes you. People you owe are shown, never tracked. */
export function billOutcome(result: SplitResult): { mine: number; owedToYou: { borrower: string; amount: number }[] } {
  const me = result.people[0]!;
  const owedToYou = result.settle
    .filter((t) => t.to === me.id)
    .map((t) => ({ borrower: result.people.find((p) => p.id === t.from)!.name, amount: t.amount }));
  return { mine: me.owes, owedToYou };
}
