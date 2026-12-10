import type { YearMonth } from "@/lib/domain/dates";
import { addMonths, monthParts } from "@/lib/domain/dates";
import { cutoffWithholding } from "@/lib/pay/withholding";
import { money, sub, type Money } from "@/lib/domain/money";
import { evaluateBudget, type BudgetMonth } from "./budget";
import type { PlanSpan } from "./plans";
import { savingsCredits, planBonuses, type BonusPayment } from "./bonus";
import { allocateFunds, type FundMonth } from "./funds";
import { monthRange } from "./months";
import { applyYearTax, buildMonthPay, taxBreakdown, type ChainCutoff, type MonthPay, type PayslipTemplate } from "./payslip";
import { TAX_ROWS } from "@/lib/pay/tax-table";
import { resolveSalaryTimeline, type MonthSalary } from "./salary";
import type {
  Allowance,
  Assumptions,
  BonusInstance,
  BonusRule,
  BudgetLine,
  Fund,
  MonthOverride,
  PayCutoff,
  PaySettings,
  RaiseAllocation,
  SalaryEvent,
} from "./types";

export interface ProjectionInput {
  start: YearMonth;
  months: number;
  events: readonly SalaryEvent[];
  allowances: readonly Allowance[];
  assumptions: Assumptions;
  settings: PaySettings;
  templates?: readonly PayslipTemplate[];
  bonusRules: readonly BonusRule[];
  bonusInstances: readonly BonusInstance[];
  lines: readonly BudgetLine[];
  allocations?: readonly RaiseAllocation[];
  funds: readonly Fund[];
  /** Start balance per fund id (see startBalances in funds.ts). */
  fundStart: Readonly<Record<string, Money>>;
  overrides?: readonly MonthOverride[];
  tightBelow?: Money;
  /** Office-day money settled to savings, by budget month (adds to that month's savings pool). */
  extraSavings?: Readonly<Record<string, Money>>;
  /** What counts as paid back, by budget month and line (see lib/budget/reimburse.ts). */
  reimbursementOverrides?: Readonly<Record<string, Readonly<Record<string, { cutoff: PayCutoff; amount: Money }>>>>;
  /** Budget plans over date ranges (each cutoff uses the plan in force, else the normal budget). */
  plans?: readonly PlanSpan[];
  /** Budget page: show one budget (a plan id, or null for the normal one) whatever the dates say. */
  forcePlan?: string | null;
  /** Add the year's tax true-up to each December's second payslip. Needs the bonuses to be passed in. */
  yearTax?: boolean;
}

export interface ProjectionMonth {
  month: YearMonth;
  salary: MonthSalary;
  /** Payslips with bonuses landing this month. */
  pay: MonthPay;
  bonuses: BonusPayment[];
  /** The budget works on regular take-home; bonuses are placed by their own splits. */
  budget: BudgetMonth;
  funds: FundMonth;
  expected: boolean;
  assumed: boolean;
}

/**
 * The whole chain for a run of months: salary timeline, payslips, bonuses, budget, fund allocation. Pure and deterministic.
 * includeExpected false is the "without expected raises" view: expected events, allowances tied to them and their raise
 * top-ups are dropped.
 */
/** Which savings lines pay which fund, and the funds fed only by their lines. */
export function fundLinks(lines: ProjectionInput["lines"], funds: ProjectionInput["funds"]): { linked: Map<string, string>; lineOnly: Set<string> } {
  const known = new Set(funds.filter((f) => !f.archived).map((f) => f.id));
  const linked = new Map(lines.filter((l) => l.fundId && known.has(l.fundId) && l.feedsSavings && l.rule !== "rest" && !l.isDraft).map((l) => [l.id, l.fundId!]));
  const topsUp = new Set(funds.filter((f) => f.topUp).map((f) => f.id));
  return { linked, lineOnly: new Set([...linked.values()].filter((id) => !topsUp.has(id))) };
}

/** The starting salary taken as in force from January of the year it started, so that year's earlier cutoffs have pay. */
export function backdatedStart(events: ProjectionInput["events"], year: number): ProjectionInput["events"] {
  const january = `${year}-01` as YearMonth;
  return events.map((e) => (e.kind === "start" && e.effectiveMonth > january && e.effectiveMonth.startsWith(String(year)) ? { ...e, effectiveMonth: january } : e));
}

/** What the year-end tax needs: pay and bonuses, but no budget or funds. */
export type PayInput = Pick<ProjectionInput, "events" | "allowances" | "assumptions" | "settings" | "templates" | "bonusRules" | "bonusInstances">;

export interface YearTax {
  year: number;
  taxable: Money;
  withheld: Money;
  due: Money;
  /** Withheld minus due: positive comes back to you. */
  difference: Money;
}

/**
 * The year's tax from its twenty-four payslips (paid ones carry your corrections), against what the annual table says is due.
 * Cutoffs before the app knew your salary are taken at the starting salary.
 */
/** Each month from January of `from`'s year to `to`, inclusive (the chain must start in January). */
export function monthsBetween(from: YearMonth, to: YearMonth): YearMonth[] {
  const out: YearMonth[] = [];
  for (let m = `${monthParts(from).year}-01` as YearMonth; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

export interface RegularTax {
  /** Income tax on each cutoff's regular pay (before one-time amounts), from the cumulative chain. */
  first: Money;
  second: Money;
  chain: { first: ChainCutoff; second: ChainCutoff };
  /** December's year-end line, set on the last cutoff of the year only: positive = more tax, negative = back to you. */
  birAdjustment: Money | null;
}

/**
 * Regular income tax for each cutoff from January, one cutoff after another (lib/pay/withholding): the year-to-date figures carry
 * from cutoff to cutoff. `months` must run from January with no gaps. `bonuses` are the year's planned bonuses (their taxable part
 * joins the month it is paid); pass them so the chain and the payslips agree.
 */
export function regularTaxSeries(input: PayInput, months: readonly YearMonth[], opts: { includeExpected: boolean }, bonuses: readonly BonusPayment[] = []): Map<YearMonth, RegularTax> {
  const salaries = resolveSalaryTimeline(input.events, input.allowances, input.assumptions, months, opts);
  const salaryOf = new Map(months.map((m, i) => [m, salaries[i]!]));
  const templates = input.templates ?? [];
  const out = new Map<YearMonth, RegularTax>();
  let year = 0;
  let ytdTaxable = 0;
  let ytdTax = 0;
  for (const m of months) {
    const correction = (cutoff: PayCutoff): number | null => {
      const edit = (input.settings.monthEdits ?? []).find((e) => e.month === m && e.cutoff === cutoff && e.source === "income_tax");
      if (edit) return edit.amount === null ? null : Number(edit.amount) / 100;
      const override = cutoff === "first" ? input.settings.taxOverrideFirst : input.settings.taxOverrideSecond;
      return override === null || override === undefined ? null : Number(override) / 100;
    };
    const { year: y, month } = monthParts(m);
    if (y !== year) {
      year = y;
      ytdTaxable = 0;
      ytdTax = 0;
    }
    const pay = buildMonthPay(salaryOf.get(m)!, input.settings, bonuses.filter((b) => b.month === m), templates);
    const chain = {} as { first: ChainCutoff; second: ChainCutoff };
    const tax: RegularTax = { first: 0 as Money, second: 0 as Money, birAdjustment: null, chain };
    for (const cutoff of ["first", "second"] as const) {
      const n = (month - 1) * 2 + (cutoff === "first" ? 1 : 2);
      const fixed = correction(cutoff);
      const r = cutoffWithholding({ year: y, n, priorYtdTaxable: ytdTaxable, priorYtdTax: ytdTax, currentTaxable: Number(cutoff === "first" ? pay.taxableFirst : pay.taxableSecond) / 100, ...(fixed !== null ? { actualWithheld: fixed } : {}) });
      chain[cutoff] = { n, ytdTaxable: money(Math.round(r.ytdTaxable * 100)), ytdTaxDue: money(Math.round(r.ytdTaxDue * 100)), priorWithheld: money(Math.round(ytdTax * 100)), actual: fixed !== null };
      ytdTaxable = r.ytdTaxable;
      ytdTax = r.ytdWithheld;
      tax[cutoff] = money(Math.round(r.taxThisCutoff * 100));
      if (r.birAdjustment !== undefined) tax.birAdjustment = money(Math.round(r.birAdjustment * 100));
    }
    out.set(m, tax);
  }
  return out;
}

/** One month's pay as the payslip shows it, with the cumulative regular tax from January. */
export function payForMonth(input: PayInput, month: YearMonth, opts: { includeExpected: boolean; withBonuses: boolean }): MonthPay {
  const months = monthsBetween(month, month);
  const range = monthsBetween(month, month);
  const bonuses = opts.withBonuses ? planBonuses(input.bonusRules, input.bonusInstances, (m) => resolveSalaryTimeline(input.events, input.allowances, input.assumptions, [m], opts)[0]!, input.settings, input.assumptions, range, input.templates ?? []) : [];
  const series = regularTaxSeries(input, months, opts, bonuses);
  const salary = resolveSalaryTimeline(input.events, input.allowances, input.assumptions, [month], opts)[0]!;
  return buildMonthPay(salary, input.settings, bonuses.filter((b) => b.month === month), input.templates ?? [], undefined, series.get(month));
}

export function yearTax(input: PayInput, year: number, opts: { includeExpected: boolean } = { includeExpected: false }): YearTax {
  const january = `${year}-01` as YearMonth;
  const december = `${year}-12` as YearMonth;
  const events = backdatedStart(input.events, year);
  const months = runProjection({ ...input, events, start: january, months: 12, lines: [], funds: [], fundStart: {}, yearTax: false }, opts);
  let taxable = 0;
  let withheld = 0;
  for (const { pay } of months) {
    taxable += pay.taxableFirst + pay.taxableSecond + pay.oneTimeTaxable;
    for (const l of [...pay.first.lines, ...pay.second.lines]) if (l.source === "income_tax") withheld += l.amount;
  }
  // The last cutoff's BIR adjustment is the year's true-up: due = withheld so far + that adjustment.
  const birAdjustment = regularTaxSeries({ ...input, events }, monthsBetween(january, december), opts, []).get(december)?.birAdjustment ?? (0 as Money);
  const due = money(withheld + birAdjustment);
  return { year, taxable: money(taxable), withheld: money(withheld), due, difference: money(-birAdjustment) };
}

export function runProjection(input: ProjectionInput, opts: { includeExpected: boolean }): ProjectionMonth[] {
  const months = monthRange(input.start, input.months);
  const cache = new Map<YearMonth, MonthSalary>();
  const salaryOf = (m: YearMonth): MonthSalary => {
    let s = cache.get(m);
    if (!s) {
      s = resolveSalaryTimeline(input.events, input.allowances, input.assumptions, [m], opts)[0]!;
      cache.set(m, s);
    }
    return s;
  };
  const templates = input.templates ?? [];
  // The cumulative chain starts in January of the first month's year, so the year-to-date figures are right from the start.
  const chainMonths = monthsBetween(input.start, months[months.length - 1]!);
  const bonuses = planBonuses(input.bonusRules, input.bonusInstances, salaryOf, input.settings, input.assumptions, chainMonths, input.templates ?? []);
  const taxNoBonuses = regularTaxSeries(input, chainMonths, opts, []);
  const taxWithBonuses = regularTaxSeries(input, chainMonths, opts, bonuses);
  const regularPay = (m: YearMonth): MonthPay => buildMonthPay(salaryOf(m), input.settings, [], templates, undefined, taxNoBonuses.get(m));
  const included = input.events.filter((e) => opts.includeExpected || e.status === "confirmed");
  const allocations = (input.allocations ?? []).filter((a) => included.some((e) => e.id === a.salaryEventId));
  const raiseExtras: Record<string, Record<PayCutoff, Money>> = {};
  for (const a of allocations) {
    const e = included.find((x) => x.id === a.salaryEventId)!;
    if (raiseExtras[e.id]) continue;
    const after = regularPay(e.effectiveMonth);
    const before = regularPay(addMonths(e.effectiveMonth, -1));
    raiseExtras[e.id] = { first: sub(after.first.takeHome, before.first.takeHome), second: sub(after.second.takeHome, before.second.takeHome) };
  }

  // December carries the year's tax true-up: the BIR adjustment, as a line (positive is more tax; the line flips sign to a refund).
  const trueUp = new Map<YearMonth, Money>(
    input.yearTax ? months.filter((m) => m.endsWith("-12")).map((m) => [m, money(-(taxWithBonuses.get(m)?.birAdjustment ?? 0))]) : [],
  );

  const budgets = months.map((m) => {
    const pay = applyYearTax(regularPay(m), trueUp.get(m) ?? (0 as Money));
    return evaluateBudget({
      month: m,
      takeHome: { first: pay.first.takeHome, second: pay.second.takeHome },
      lines: input.lines,
      allocations,
      events: included,
      raiseExtras,
      tightBelow: input.tightBelow,
      plans: input.plans,
      forcePlan: input.forcePlan,
      extraSavings: input.extraSavings?.[m],
      reimbursementOverrides: input.reimbursementOverrides?.[m],
    });
  });

  const credits = savingsCredits(bonuses);
  // A payroll savings plan is already out of take-home, so it does not touch the budget; it goes straight into the fund it names, in full
  // (whatever that fund's target), and that fund never resets.
  const planFund = input.settings.savingsPlanFundId ?? null;
  const planCredits = new Map<YearMonth, Record<string, Money>>();
  if (planFund) {
    for (const m of months) {
      const pay = regularPay(m);
      const saved = [...pay.first.lines, ...pay.second.lines].filter((l) => l.source === "savings_plan").reduce((t, l) => t + l.amount, 0);
      if (saved > 0) planCredits.set(m, { [planFund]: saved as Money });
    }
  }
  // A savings line that belongs to a fund pays that fund itself; the rest of the savings is shared among the funds by their rules.
  // A fund with a line in any budget is fed by lines (so a budget without its line gives it nothing), unless it also tops up.
  const { linked, lineOnly } = fundLinks(input.lines, input.funds);
  const savings = budgets.map((b) => {
    const lineCredits: Record<string, Money> = {};
    let direct = 0;
    for (const row of b.lines) {
      const fundId = linked.get(row.lineId);
      if (!fundId || row.total <= 0) continue;
      lineCredits[fundId] = ((lineCredits[fundId] ?? 0) + row.total) as Money;
      direct += row.total;
    }
    return { pool: (b.savingsPool - direct) as Money, lineCredits };
  });
  const fundMonths = allocateFunds(
    input.funds,
    input.fundStart,
    months.map((m, i) => ({ month: m, pool: savings[i]!.pool, lineCredits: savings[i]!.lineCredits, bonusSavings: credits.get(m), planCredits: planCredits.get(m) })),
    input.overrides ?? [],
    planFund,
    lineOnly,
  );

  return months.map((m, i) => {
    const salary = salaryOf(m);
    return {
      month: m,
      salary,
      pay: applyYearTax(buildMonthPay(salary, input.settings, bonuses.filter((b) => b.month === m), templates, undefined, taxWithBonuses.get(m)), trueUp.get(m) ?? (0 as Money)),
      bonuses: bonuses.filter((b) => b.month === m),
      budget: budgets[i]!,
      funds: fundMonths[i]!,
      expected: salary.expected,
      assumed: salary.assumed,
    };
  });
}

export interface ExpectedComparison {
  with: ProjectionMonth[];
  without: ProjectionMonth[];
  /** Per month: what the expected raises add (with minus without). */
  difference: { month: YearMonth; takeHome: Money; savingsPool: Money }[];
}

/** Run the projection with and without expected raises, for the Forecast compare switch and Budget's "without expected raises" view. */
export function runWithAndWithoutExpected(input: ProjectionInput): ExpectedComparison {
  const withExpected = runProjection(input, { includeExpected: true });
  const withoutExpected = runProjection(input, { includeExpected: false });
  return {
    with: withExpected,
    without: withoutExpected,
    difference: withExpected.map((m, i) => ({
      month: m.month,
      takeHome: sub(m.pay.takeHome, withoutExpected[i]!.pay.takeHome),
      savingsPool: sub(m.budget.savingsPool, withoutExpected[i]!.budget.savingsPool),
    })),
  };
}
