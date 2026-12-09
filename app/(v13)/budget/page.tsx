import Link from "next/link";
import { lineInBudget, normalContingency, settledDays, linesOfBudget, eachLineOnce } from "@/lib/budget/pools";
import { planFor } from "@/lib/budget/plans";
import { poolFunding } from "@/lib/budget/pool-funding";
import { loadFundCards } from "@/lib/funds/cards";
import { cutoffText, monthFlag } from "@/lib/budget/view";
import { buildBudgetScreen, monthLabel, TIGHT, type BudgetScreen } from "@/lib/budget/screen";
import { loadBudget, type BudgetData } from "@/lib/budget/load";
import { poolBalanceNow, poolExcess } from "@/lib/budget/pools";
import { cutoffOfficeDays, settleRows } from "@/lib/budget/rto";
import type { YearMonth } from "@/lib/domain/dates";
import { formatPesos, money, sum, type Money as MoneyValue } from "@/lib/domain/money";
import { rtoDayBudget } from "@/lib/engine/budget";
import { usualOfficeDays } from "@/lib/engine/months";
import type { ProjectionMonth } from "@/lib/engine/projection";
import { shortDate, rangeLabel } from "@/lib/now/format";
import { createClient } from "@/lib/supabase/server";
import { Money } from "@/components/v13/money";
import { BudgetBoard } from "@/components/v13/budget/board";
import { BudgetInfo, PlanPicker } from "@/components/v13/budget/plan-picker";
import { payrollOnLines, withPayroll } from "@/lib/budget/payroll";
import { applyMoves } from "@/lib/budget/moves";
import { YearMonths } from "@/components/v13/budget/year-months";
import { CategoriesCard, PoolsCard, RtoCard, SettleCard } from "@/components/v13/budget/side-cards";
import { HeroAmount } from "@/components/v13/hero-eye";
import { SwapRegion } from "@/components/v13/swap-region";

export const metadata = { title: "Budget · Bad(yet)" };

const PALETTE = ["var(--accent)", "var(--blue)", "var(--gold)", "var(--violet)", "var(--teal)"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default async function Budget({ searchParams }: { searchParams: Promise<{ v?: string; m?: string; cmp?: string; c?: string; p?: string }> }) {
  const supabase = await createClient();
  if (!supabase) return <p className="v-main">Supabase is not configured.</p>;
  const sp = await searchParams;
  const [data, fundCards] = await Promise.all([loadBudget(supabase), loadFundCards(supabase)]);
  const thisMonth = data.salary.thisMonth;
  const cmp = sp.cmp === "1";
  // ?p=<plan id> shows that plan's budget, ?p=normal the normal one; without it, the budget in force this cutoff.
  const screen = buildBudgetScreen(data, { fut: sp.v === "fut", month: sp.m, compare: cmp, plan: sp.p === "normal" ? null : sp.p });
  const { hasStart, fut, month, year, nowRun, yearRun, yearWithout, shown, groups, topUpRaises } = screen;
  const cutoffKey = data.period.which === 1 ? "first" : "second";
  // This month as a whole, or one cutoff of it (?c=1 or ?c=2).
  const view: "first" | "second" | null = !fut && sp.c === "1" ? "first" : !fut && sp.c === "2" ? "second" : null;
  const colors = PALETTE;

  const keepPlan = (sep: string) => (sp.p && /^(normal|[0-9a-f-]{36})$/i.test(sp.p) ? `${sep}p=${sp.p}` : "");
  const link = (q: Record<string, string>) => `/budget?${new URLSearchParams(q).toString()}`;

  return (
    <main className="v-main">
      <div className="v-stack v-l">
        <div className="v-row v-sp v-wrap">
          <div>
            <h1>Budget</h1>
            <div className="v-lbl">{fut ? "Rules re-run against each month's projected take-home" : `${monthLabel(data.period.month)} · what the rules say, and what has gone out so far`}</div>
          </div>
          <div className="v-seg" role="group" aria-label="View">
            <Link href="/budget" className="v-segl" aria-current={!fut ? "true" : undefined}>This month</Link>
            <Link href="/budget?v=fut" className="v-segl" aria-current={fut ? "true" : undefined}>Future years</Link>
          </div>
        </div>

        {!hasStart || !shown ? (
          <div className="v-note"><b>No salary on file yet.</b> The budget needs your take-home. Add your salary under Salary first.</div>
        ) : (
          <div className="v-cols3">
            <div className="v-stack">
              {fut ? <FutureYears year={year} thisYear={Number(thisMonth.slice(0, 4))} month={month} run={yearRun!} without={yearWithout} cmp={cmp} link={link} groupsList={data.groups} colors={colors} /> : null}
              <Summary screen={screen} data={data} thisMonth={thisMonth} />
              {!fut ? (
                <div className="v-seg" role="group" aria-label="Show" style={{ alignSelf: "flex-start" }}>
                  <Link href={`/budget${keepPlan("?")}`} className="v-segl" aria-current={view === null ? "true" : undefined}>Whole month</Link>
                  <Link href={`/budget?c=1${keepPlan("&")}`} className="v-segl" aria-current={view === "first" ? "true" : undefined}>1st cutoff{cutoffKey === "first" ? " (now)" : ""}</Link>
                  <Link href={`/budget?c=2${keepPlan("&")}`} className="v-segl" aria-current={view === "second" ? "true" : undefined}>2nd cutoff{cutoffKey === "second" ? " (now)" : ""}</Link>
                </div>
              ) : null}
              <SwapRegion shape="list">
              {fut && cmp ? <Compare shown={shown} without={yearWithout?.find((m) => m.month === month) ?? null} /> : null}
              <BudgetBoard
                groups={groups}
                colors={colors}
                categories={data.categories.map((c) => ({ id: c.id, name: c.name, groupId: c.groupId }))}
                accounts={data.accounts}
                showSpent={!fut && (view === null || view === cutoffKey)}
                takeHome={shown.pay.takeHome}
                cutoff={view}
                cutoffTakeHome={view ? shown.pay[view].takeHome : 0}
                planId={fut ? null : screen.plan.selected}
                payroll={payrollOnLines(shown.pay, groups)}
                moves={screen.moves}
                reimbursements={screen.reimbursements}
                funds={fundCards}
              />
              </SwapRegion>
              {topUpRaises.length > 0 ? (
                <div className="v-note">Top-ups come from raises: <b>{topUpRaises.join(", ")}</b>. Change or remove the raise and they follow.</div>
              ) : null}
            </div>
            {nowRun ? <Side data={data} nowRun={nowRun} cutoffKey={cutoffKey} /> : null}
          </div>
        )}
      </div>
    </main>
  );
}

function Summary({ screen, data, thisMonth }: { screen: BudgetScreen; data: BudgetData; thisMonth: string }) {
  const { shown, fut, wantsAdj, rest, unassigned, flag, payrollTotal, plan } = screen;
  // The hero counts what your payslip takes (other deductions, savings plan) in both the total and the fixed amount.
  const take = money(screen.takeHome + payrollTotal);
  const fixed = money(screen.fixed + payrollTotal);
  if (!shown) return null;
  const b = shown.budget;
  // The same category totals as the board below, as shares of the whole pay.
  const groups = withPayroll(applyMoves(screen.groups, screen.moves).groups, payrollOnLines(shown.pay, screen.groups), screen.takeHome);
  const share = (v: number) => (take > 0 ? Math.round((v / take) * 100) : 0);
  const parts = [
    ...groups.map((g, i) => ({ key: g.id, name: g.name, amount: g.total, color: PALETTE[i % PALETTE.length]! as string | null })),
    { key: "free", name: "Not assigned", amount: unassigned, color: null },
  ].filter((p) => p.amount > 0);
  return (
    <>
      <section className="v-hero">
        <div className="v-bhead">
          <div>
            <div className="v-lbl">
              Left of take-home, {monthLabel(shown.month)}{shown.assumed ? " (assumed raise)" : ""}
              {!fut ? <BudgetInfo plan={plan.list.find((p) => p.id === plan.selected) ?? null} /> : null}
            </div>
            <HeroAmount>
              <div className="v-big" style={{ fontSize: 38 }}><span className="amt v-num">{formatPesos(unassigned)}</span><span className="v-lbl" style={{ fontSize: 18, fontWeight: 700 }}> / <span className="amt v-num">{formatPesos(take)}</span></span></div>
            </HeroAmount>
          </div>
          {!fut ? <PlanPicker plans={plan.list} selected={plan.selected} activeNow={plan.activeNow} thisMonth={thisMonth} /> : null}
        </div>
        <div className="v-bsub">
          {flag === "over" ? <span className="v-est">Lines are over take-home</span> : unassigned > 0 ? "Not assigned to any line yet" : "Every peso is assigned"}
          {payrollTotal > 0 ? <> · includes <b><Money value={payrollTotal} /></b> from your payslip</> : null}
          {shown.assumed ? <> · <span className="v-est">assumed raise year</span></> : null}
          {shown.expected ? <> · <span className="v-est">includes an expected raise</span></> : null}
        </div>
        <div className="v-bcols">
          <div><small>Fixed lines</small><b><Money value={fixed} /></b><span>{share(fixed)}% of take-home</span></div>
          {!fut ? (
            <div>
              <small>Daily pool this cutoff{wantsAdj !== 0 ? " (incl. pools)" : ""}</small>
              <b><Money value={money(b.dailyPool[data.period.which === 1 ? "first" : "second"] + wantsAdj)} /></b>
              <span>{rangeLabel(data.period.start, data.period.end)}</span>
            </div>
          ) : null}
        </div>
        {parts.length > 0 ? (
          <>
            <div className="v-alloc" role="img" aria-label={parts.map((p) => `${p.name} ${share(p.amount)} percent`).join(", ")}>
              {parts.map((p) => <i key={p.key} className={p.color ? undefined : "v-free"} style={{ flex: p.amount, backgroundColor: p.color ?? undefined }} />)}
            </div>
            <div className="v-allockey">
              {parts.map((p) => (
                <span key={p.key}><i className={p.color ? undefined : "v-free"} style={{ backgroundColor: p.color ?? undefined }} />{p.name} <b>{share(p.amount)}%</b> <Money value={money(p.amount)} /></span>
              ))}
            </div>
          </>
        ) : null}
      </section>
      {flag === "over" ? (
        <div className="v-flag v-bad"><b>!</b><span>Fixed and percent lines are over take-home in {monthLabel(shown.month)}. Trim a line or move a start date.</span></div>
      ) : flag === "tight" ? (
        <div className="v-flag"><b>!</b><span>Tight month: only <Money value={rest} /> is left over after your fixed and percent lines.</span></div>
      ) : null}
    </>
  );
}

function Compare({ shown, without }: { shown: ProjectionMonth; without: ProjectionMonth | null }) {
  if (!shown.expected || !without) return <div className="v-note"><b>Nothing to compare.</b> No expected raise has taken effect by {monthLabel(shown.month)}.</div>;
  const tops = (m: ProjectionMonth) => sum(m.budget.lines.flatMap((l) => l.topUps.map((t) => money(t.first + t.second))));
  const rest = (m: ProjectionMonth) => money(m.budget.rest.first + m.budget.rest.second);
  const rows: [string, MoneyValue, MoneyValue][] = [
    ["Take-home", shown.pay.takeHome, without.pay.takeHome],
    ["Top-ups you tied to the raise", tops(shown), tops(without)],
    ["Planned (every other line)", money(shown.budget.planned.first + shown.budget.planned.second - tops(shown)), money(without.budget.planned.first + without.budget.planned.second - tops(without))],
    ["Whatever is left", rest(shown), rest(without)],
  ];
  return (
    <section className="v-card" aria-labelledby="cmph">
      <h2 id="cmph">{monthLabel(shown.month)}, with and without your expected raises</h2>
      <div className="v-scrollx">
        <table>
          <thead><tr><th>Per month</th><th>With</th><th>Without</th><th>Difference</th></tr></thead>
          <tbody>{rows.map(([n, a, c]) => <tr key={n}><td>{n}</td><td className="v-num"><Money value={a} /></td><td className="v-num"><Money value={c} /></td><td className={`v-num ${a - c >= 0 ? "v-pos" : "v-neg"}`}><Money value={money(a - c)} signed /></td></tr>)}</tbody>
        </table>
      </div>
      <p className="v-xs v-muted" style={{ margin: "10px 0 0" }}>&quot;Without&quot; means the expected raises never happen, so the top-ups you tied to them disappear too.</p>
    </section>
  );
}

function FutureYears({ year, thisYear, month, run, without, cmp, link, groupsList, colors }: {
  year: number; thisYear: number; month: YearMonth; run: ProjectionMonth[]; without: ProjectionMonth[] | null; cmp: boolean;
  link: (q: Record<string, string>) => string; groupsList: BudgetData["groups"]; colors: string[];
}) {
  const maxTake = Math.max(...run.map((m) => m.pay.takeHome), 1);
  const years = Array.from({ length: 6 }, (_, i) => thisYear + i);
  return (
    <>
      <div className="v-row v-sp v-wrap">
        <div className="v-seg" role="group" aria-label="Year">
          {years.map((y) => <Link key={y} href={link({ v: "fut", m: `${y}-${month.slice(5)}`, ...(cmp ? { cmp: "1" } : {}) })} className="v-segl" aria-current={y === year ? "true" : undefined}>{y}</Link>)}
        </div>
        <Link className="v-btn v-sm" aria-pressed={cmp} href={link({ v: "fut", m: month, ...(cmp ? {} : { cmp: "1" }) })}>{cmp ? "Hide comparison" : "Compare without expected raises"}</Link>
      </div>
      <section className="v-card">
        <div className="v-row v-sp v-wrap"><h2>{year} by month</h2><div className="v-legend">{groupsList.map((g, i) => <span key={g.id}><i className="v-dot" style={{ background: colors[i % colors.length] }} />{g.name}</span>)}</div></div>
        <YearMonths
          key={year}
          year={year}
          cols={run.map((m) => {
            const flag = monthFlag(m.budget, money(TIGHT));
            return {
              month: m.month,
              short: MON[Number(m.month.slice(5)) - 1]!,
              href: link({ v: "fut", m: m.month, ...(cmp ? { cmp: "1" } : {}) }),
              selected: m.month === month,
              flag: flag === "over" || flag === "tight" ? flag : null,
              expected: m.expected,
              h: (m.pay.takeHome / maxTake) * 96,
              aria: `${monthLabel(m.month)}: take-home ${formatPesos(m.pay.takeHome)}${flag ? `, ${flag === "over" ? "over budget" : "tight"}` : ""}${m.expected ? ", includes an expected raise" : ""}`,
            };
          })}
        />
        <div className="v-xs v-muted" style={{ marginTop: 8 }}>Bar height = take-home. ! = tight or over. ○ = includes an expected raise.</div>
      </section>
    </>
  );
}

function Side({ data, nowRun, cutoffKey }: { data: BudgetData; nowRun: ProjectionMonth; cutoffKey: "first" | "second" }) {
  const period = { start: data.period.start, end: data.period.end };
  const normalCont = normalContingency(data.lines);
  // The budget in force this cutoff: its copy of a line is what funds that line's pool now.
  const inForce = planFor(data.plans, data.period.month, cutoffKey);
  const lineNow = (id: string | null) => lineInBudget(data.lines, id, inForce)?.id ?? id;
  const contLine = data.lines.find((l) => l.id === lineNow(normalCont?.id ?? null)) ?? null;
  const amountOf = (id: string | null) => (id ? (nowRun.budget.lines.find((l) => l.lineId === id)?.[cutoffKey] ?? 0) : 0);
  const days = cutoffOfficeDays(period, data.officeDays, data.overrides);
  const usualCount = usualOfficeDays(period, data.officeDays);
  const dayBudget = rtoDayBudget(nowRun.budget.rtoTotal[cutoffKey], usualCount);
  const extra = days.filter((d) => d.extra).length;

  const funding = poolFunding(data);
  const pools = data.pools.map((p) => {
    const perCutoff = money(amountOf(lineNow(p.lineId)));
    const balance = poolBalanceNow({ funded: funding.funded(p.lineId, p.createdOn), entries: p.entries });
    return { p, perCutoff, balance, excess: poolExcess(balance, p.keepUpTo) };
  });
  const cont = normalCont ? pools.find((x) => x.p.lineId === normalCont.id) : undefined;
  const settled: ReadonlyMap<string, string> = settledDays(data.pools);
  const rows = settleRows({ days, spendByDay: data.spendByDay, dayBudget, settledDays: new Set(settled.keys()), today: data.today });


  const catView = data.categories.map((c) => ({ id: c.id, name: c.name, color: c.color ?? "var(--muted)", groupId: c.groupId, lines: data.lines.filter((l) => l.categoryId === c.id).length }));

  return (
    <aside className="v-stack">
      <SettleCard
        rows={rows.map((r) => ({ date: r.date, weekday: days.find((d) => d.date === r.date)!.weekday, spent: r.spent, budget: r.budget, diff: r.diff, skipped: r.skipped, settledTo: settled.get(r.date) ?? null }))}
        excess={cont?.excess ?? 0}
      />
      <RtoCard
        usual={data.officeDays}
        days={days.map((d) => ({ date: d.date, weekday: d.weekday, usual: d.usual, office: d.office, extra: d.extra }))}
        today={data.today}
        dayBudget={dayBudget}
        contingency={amountOf(contLine?.id ?? null)}
        extraUsed={extra * dayBudget}
        rtoLines={linesOfBudget(data.lines, inForce).filter((l) => l.kind === "rto").map((l) => ({ id: l.id, name: l.name, amount: amountOf(l.id) }))}
        contingencyName={contLine?.name ?? null}
        range={rangeLabel(data.period.start, data.period.end)}
        planned={days.filter((d) => d.office && d.usual).length}
        skipped={days.filter((d) => d.skipped).length}
      />
      <PoolsCard
        pools={pools.map(({ p, perCutoff, balance, excess }) => ({
          id: p.id, name: p.name, balance, excess, perCutoff, keepUpTo: p.keepUpTo,
          log: [...p.entries].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn)).slice(0, 4).map((e) => ({ when: shortDate(e.occurredOn), what: e.note ?? e.kind, amount: ["use", "to_wants", "over_from_excess"].includes(e.kind) ? -e.amount : e.amount })),
        }))}
        lines={eachLineOnce(data.lines).filter((l) => l.rule !== "rest").map((l) => ({ id: l.id, name: l.name }))}
      />
      <CategoriesCard categories={catView} groups={data.groups.map((g) => ({ id: g.id, name: g.name }))} />
      <div className="v-note"><b>Lines are rules.</b> Change take-home on the Salary page and every future month here moves with it. {cutoffText("both")} lines apply their amount to each cutoff.</div>
    </aside>
  );
}
