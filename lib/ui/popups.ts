/** Small rules behind the web pop-ups, kept apart so they can be tested. */

const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The date picker's shortcut chips: days ahead when only the future is allowed, days back when only the past is. */
export function dateShortcuts(today: string, min?: string, max?: string): { label: string; value: string }[] {
  const days: [string, number][] = [["Today", 0]];
  if (min && min >= today) days.push(["Tomorrow", 1], ["In 1 week", 7]);
  else if (max && max <= today) days.push(["Yesterday", -1], ["1 week ago", -7]);
  else days.push(["Yesterday", -1], ["Tomorrow", 1]);
  return days.map(([label, n]) => ({ label, value: addDays(today, n) })).filter((s) => (!min || s.value >= min) && (!max || s.value <= max));
}

const MONEY_APPS = [
  /bank|\bbpi\b|\bbdo\b|rcbc|cimb|tonik|gotyme/, // banks
  /gcash|paymaya|\bmaya\b|paypal|\bwise\b|coins\.ph|\bcoins\b|wallet/, // wallets
  /grab|foodpanda|shopee|lazada/, // delivery and shopping
];

/** 0 = bank, 1 = wallet, 2 = delivery; null for any other app. */
export function moneyRank(app: { package: string; label: string | null }): number | null {
  const text = `${app.label ?? ""} ${app.package}`.toLowerCase();
  const at = MONEY_APPS.findIndex((r) => r.test(text));
  return at < 0 ? null : at;
}

/** Money apps first (banks, wallets, delivery), then every other app in the order given. */
export function splitMoneyApps<T extends { package: string; label: string | null }>(apps: T[]): { money: T[]; other: T[] } {
  const ranked = apps.map((app) => ({ app, rank: moneyRank(app) }));
  return {
    money: ranked.filter((x) => x.rank !== null).sort((a, b) => a.rank! - b.rank!).map((x) => x.app),
    other: ranked.filter((x) => x.rank === null).map((x) => x.app),
  };
}

/** The quick amounts when money goes to a card: the unpaid statement (if it is less than everything) and everything owed. In centavos. */
export function cardQuickAmounts(owed: number, statement: number | null): { label: "Statement" | "All"; amount: number }[] {
  const out: { label: "Statement" | "All"; amount: number }[] = [];
  if (statement !== null && statement > 0 && statement < owed) out.push({ label: "Statement", amount: statement });
  if (owed > 0) out.push({ label: "All", amount: owed });
  return out;
}

/** What an account shows after money moves in (positive) or out (negative). A card shows what is still owed. Balances in centavos. */
export function shownAfter(kind: string, balance: number, move: number): number {
  const next = balance + move;
  return kind === "credit" ? Math.max(0, -next) : next;
}
