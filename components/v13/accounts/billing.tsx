import type { Card } from "@/lib/cards/load";
import { money } from "@/lib/domain/money";
import { shortDate } from "@/lib/now/format";
import { Money } from "@/components/v13/money";

/** A card's billing periods: charged, paid and still to pay, newest first. */
export function Billing({ card }: { card: Card }) {
  if (card.periods.length === 0) return <p className="v-note" style={{ marginBottom: 14 }}>Add the statement day and due day under Edit account to see billing periods and reminders.</p>;
  return (
    <section aria-label="Billing periods" style={{ marginBottom: 14 }}>
      <b>Billing periods</b>
      {card.periods.map((p) => (
        <div className="v-calc" key={p.end}>
          <div className="v-r">
            <span>{shortDate(p.start)} to {shortDate(p.end)}</span>
            <span className="v-xs v-muted">{p.open ? "running" : p.remaining === 0 ? "paid" : p.dueOn ? `due ${shortDate(p.dueOn)}` : "to pay"}</span>
          </div>
          <div className="v-r"><span className="v-muted">Spent</span><Money value={money(p.spent)} /></div>
          {p.open ? null : <div className="v-r"><span className="v-muted">Statement total</span><Money value={money(p.statement)} /></div>}
          <div className="v-r"><span className="v-muted">Paid</span><Money value={money(p.paid)} /></div>
          <div className="v-r v-t"><span>{p.open ? "Owed now" : "Still to pay"}</span><Money value={money(p.remaining)} /></div>
        </div>
      ))}
    </section>
  );
}
