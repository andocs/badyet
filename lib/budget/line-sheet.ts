/** What the web and phone "add a line" sheets share: which sheet a group gets, its wording, and the line summed up in a sentence. */

export type SheetKind = "essentials" | "savings" | "wants";

/** A group that feeds savings gets the savings sheet, Wants gets its own, and any other group is spending you need. */
export const sheetKind = (group: { name: string; feedsSavings: boolean }): SheetKind => (group.feedsSavings ? "savings" : /\bwants?\b/i.test(group.name) ? "wants" : "essentials");

export const SHEET: Record<SheetKind, { add: string; edit: string; sub: string; nameLabel: string; example: string; more: string }> = {
  essentials: { add: "New essential", edit: "Edit essential", sub: "A bill or something you need", nameLabel: "What is it?", example: "Electric bill", more: "daily spend, dates, draft" },
  savings: { add: "New savings", edit: "Edit savings", sub: "Money you set aside", nameLabel: "What are you saving for?", example: "New laptop", more: "how it is set, account, dates" },
  wants: { add: "New want", edit: "Edit want", sub: "Spending you choose", nameLabel: "What is it?", example: "Eating out", more: "account, dates, draft" },
};

export interface SummaryInput {
  rule: "fixed" | "pct" | "rest";
  cutoff: "first" | "second" | "both";
  /** Fixed lines, in centavos: the amount (or the 1st cutoff's), and the 2nd cutoff's if it differs. undefined = unreadable. */
  first: number | undefined;
  second: number | null | undefined;
  percent: number;
  takeHome: number;
}

/** What the line comes to in a month (centavos); null while it cannot be known. */
export function monthlyOf(i: SummaryInput): number | null {
  if (i.rule === "rest") return null;
  if (i.rule === "pct") return Number.isFinite(i.percent) && i.percent > 0 ? Math.round((i.takeHome * i.percent) / 100) : null;
  if (i.first === undefined || i.second === undefined) return null;
  return i.cutoff === "both" ? i.first + (i.second ?? i.first) : i.first;
}

/** The sentence under the sheet: the bold part, then the rest. */
export function lineSummary(i: SummaryInput, peso: (centavos: number) => string): { strong: string; rest: string } {
  if (i.rule === "rest") return { strong: "", rest: "Takes whatever the other lines leave." };
  const month = monthlyOf(i);
  if (month === null) return { strong: "", rest: i.rule === "pct" ? "Enter a percent." : "Enter an amount." };
  const strong = `${peso(month)} a month`;
  if (i.rule === "pct") return { strong, rest: " at this month's take-home. It follows your pay as it grows." };
  if (i.cutoff !== "both") return { strong, rest: `, in the ${i.cutoff === "first" ? "1st" : "2nd"} cutoff.` };
  const second = i.second ?? i.first!;
  return { strong, rest: second === i.first ? `, ${peso(i.first)} each cutoff.` : `: ${peso(i.first!)} in the 1st cutoff, ${peso(second)} in the 2nd.` };
}

/** How many months a goal takes at this much a month. */
export const goalMonths = (goal: number, monthly: number): number | null => (goal > 0 && monthly > 0 ? Math.ceil(goal / monthly) : null);
