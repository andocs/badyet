import type { ProjectionInput } from "@/lib/engine/projection";
import type { PlanSpan } from "@/lib/engine/plans";

/** Which budget the Forecast runs on: each plan on its own dates, or one budget for every month to compare them. */
export const SCHEDULED = "scheduled";
export const NORMAL = "normal";

export interface BudgetChoice {
  key: string;
  label: string;
}

/** Nothing to choose until you have a second budget. */
export function budgetChoices(plans: readonly PlanSpan[]): BudgetChoice[] {
  if (plans.length === 0) return [];
  return [
    { key: SCHEDULED, label: "As scheduled (each budget on its dates)" },
    { key: NORMAL, label: "Normal budget every month" },
    ...plans.map((p) => ({ key: p.id, label: `${p.name} every month` })),
  ];
}

/** The forecast input run on the chosen budget. An unknown choice is "as scheduled". */
export function onBudget(input: ProjectionInput, plans: readonly PlanSpan[], key: string): ProjectionInput {
  if (key === NORMAL) return { ...input, forcePlan: null };
  return plans.some((p) => p.id === key) ? { ...input, forcePlan: key } : input;
}
