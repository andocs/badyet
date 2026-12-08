import { Money } from "@/components/v13/money";
import { isoDate } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import { loadHistory, monthTitle } from "@/lib/history/months";
import { todayManila } from "@/lib/plans/validate";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Past months · Bad(yet)" };

export default async function History() {
  const supabase = await createClient();
  if (!supabase) return <p className="v-main">Supabase is not configured.</p>;
  const months = await loadHistory(supabase, isoDate(todayManila()));
  return (
    <main className="v-main">
      <div className="v-stack">
        <div>
          <h1>Past months</h1>
          <div className="v-lbl">Spending you have confirmed, less refunds. Transfers, card payments and lending are not counted.</div>
        </div>
        {months.map((m, i) => (
          <details key={m.month} className="v-card" open={i === 0}>
            <summary className="v-row v-sp" style={{ cursor: "pointer" }}>
              <h2 style={{ margin: 0 }}>{monthTitle(m.month)}{i === 0 ? " (so far)" : ""}</h2>
              <b className="num"><Money value={money(m.total)} /></b>
            </summary>
            <div className="v-calc" style={{ marginTop: 10 }}>
              {m.categories.length === 0 ? <div className="v-r"><span className="v-muted">Nothing recorded.</span></div> : null}
              {m.categories.map((c) => (
                <div className="v-r" key={c.id ?? "none"}>
                  <span>{c.name}</span>
                  <Money value={money(c.amount)} />
                </div>
              ))}
            </div>
          </details>
        ))}
      </div>
    </main>
  );
}
