import { cutoffRefLabel } from "@/lib/budget/plans";
import type { ProjectionInput } from "@/lib/engine/projection";
import type { PlanSpan } from "@/lib/engine/plans";

/**
 * Which budgets the Forecast counts. A plan only ever applies between its own start and end cutoffs, with the normal budget the rest of
 * the time: everything as you set it up, the normal budget with your plans left out, or (with several plans) just one of them.
 */
export const SCHEDULED = "scheduled";
export const NORMAL = "normal";

export interface BudgetChoice {
  key: string;
  label: string;
  /** When each counted plan applies. */
  note: string;
}

const dates = (p: PlanSpan) => `${p.name} applies from the ${cutoffRefLabel(p.from)} to the ${cutoffRefLabel(p.to)}`;
const counting = (plans: readonly PlanSpan[]) => `${plans.map(dates).join("; ")}. The normal budget covers the rest.`;

/** Nothing to choose until you have a second budget. */
export function budgetChoices(plans: readonly PlanSpan[]): BudgetChoice[] {
  if (plans.length === 0) return [];
  const one = plans.length === 1;
  return [
    { key: SCHEDULED, label: one ? `With ${plans[0]!.name}` : "With all plans", note: counting(plans) },
    { key: NORMAL, label: "Normal budget only", note: one ? `${plans[0]!.name} is left out.` : "Your plans are left out." },
    ...(one ? [] : plans.map((p) => ({ key: p.id, label: `Only ${p.name}`, note: counting([p]) }))),
  ];
}

/** The forecast input with the chosen budgets counted. An unknown choice counts everything. */
export function onBudget(input: ProjectionInput, plans: readonly PlanSpan[], key: string): ProjectionInput {
  if (key === NORMAL) return { ...input, forcePlan: null };
  const only = plans.find((p) => p.id === key);
  return only ? { ...input, plans: [only] } : input;
}
