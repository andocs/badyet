import Link from "next/link";
import { notFound } from "next/navigation";
import { stableColor } from "@/lib/accounts/order";
import { cardDue, daysBetween } from "@/lib/cards/billing";
import { loadCards } from "@/lib/cards/load";
import { isoDate } from "@/lib/domain/dates";
import { money } from "@/lib/domain/money";
import { todayManila } from "@/lib/plans/validate";
import { createClient } from "@/lib/supabase/server";
import { Billing } from "@/components/v13/accounts/billing";
import { CardPayAmount } from "@/components/v13/accounts/card-pay";
import { CardSettingsFields } from "@/components/v13/accounts/card-settings";
import { shortDate } from "@/lib/now/format";
import { FormDialog } from "@/components/v13/form-dialog";
import { Money } from "@/components/v13/money";
import { FormPick } from "@/components/v13/pick";
import { moveMoney, saveCard } from "../actions";

export const metadata = { title: "Card · Bad(yet)" };

const COLORS = ["#2F5BD7", "#087A5A", "#B03030", "#7A3FB8", "#0F7A95", "#B83A86"];

/** One credit card: what is owed, its statements and their payments. `?pay=full` or `?pay=partial` opens Record payment. */
export default async function CardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ pay?: string }> }) {
  const supabase = await createClient();
  if (!supabase) return <p className="v-main">Supabase is not configured.</p>;
  const [{ id }, { pay }] = await Promise.all([params, searchParams]);
  const today = isoDate(todayManila());
  const [{ cards }, acct] = await Promise.all([
    loadCards(supabase, today),
    supabase.from("accounts").select("id, name, kind, last4, color").is("archived_at", null).order("sort").order("created_at"),
  ]);
  const accounts = (acct.data ?? []) as { id: string; name: string; kind: string; last4: string | null; color: string | null }[];
  const card = cards.find((c) => c.id === id);
  const account = accounts.find((a) => a.id === id);
  if (!card || !account) notFound();

  const color = account.color ?? stableColor(account.id, COLORS);
  const sources = accounts.filter((a) => a.kind !== "credit");
  const last = card.periods[1];
  const dueIn = last && last.remaining > 0 && last.dueOn ? daysBetween(today, last.dueOn) : null;
  const full = cardDue(card.periods, card.owed);
  const used = card.limit ? Math.floor((card.owed * 100) / card.limit) : null;

  const head = (
    <div className="v-acard v-chead" style={{ "--c": color } as React.CSSProperties}>
      <span className="v-an">
        <span>{card.name}{account.last4 ? ` ·· ${account.last4}` : ""}</span>
        {dueIn === null ? null : <span className="v-tagx">{dueIn < 0 ? "overdue" : dueIn === 0 ? "due today" : `due in ${dueIn} ${dueIn === 1 ? "day" : "days"}`}</span>}
      </span>
      <span className="v-ak">Owed now</span>
      <span className="v-ab"><Money value={money(card.owed)} /></span>
      {used === null ? null : (
        <>
          <span className="v-usebar" aria-hidden="true"><i style={{ width: `${Math.min(100, used)}%` }} /></span>
          <span className="v-as v-row v-sp">
            <span>{used}% of <Money value={money(card.limit!)} /></span>
            <span><Money value={money(Math.max(0, card.limit! - card.owed))} /> available</span>
          </span>
        </>
      )}
    </div>
  );

  const actions = (
    <>
      {sources.length > 0 ? (
        <FormDialog trigger="Record payment" triggerClassName="v-btn v-pri" title="Record payment" action={moveMoney} submitLabel="Record payment" defaultOpen={Boolean(pay)}>
          <input type="hidden" name="to" value={card.id} />
          <div className="v-field">
            <span className="v-flab">From</span>
            <FormPick label="From" name="from" defaultValue={sources[0]!.id} options={sources.map((a) => ({ value: a.id, label: a.name }))} />
          </div>
          <CardPayAmount partial={pay === "partial"} due={{ amount: full.amount, label: full.end ? `Left on the ${shortDate(full.end)} statement` : "Owed now" }} />
          <p className="v-xs v-muted" style={{ margin: 0 }}>Moves money to {card.name}. Counts as a transfer, not an expense.</p>
        </FormDialog>
      ) : null}
      <FormDialog trigger="Card settings" title="Card settings" action={saveCard} submitLabel="Save">
        <div className="v-row">
          <span className="v-av" style={{ background: color }} aria-hidden="true">{card.name[0]}</span>
          <span className="v-xs v-muted">{card.name}{account.last4 ? ` ·· ${account.last4}` : ""}</span>
        </div>
        <CardSettingsFields card={card} today={today} />
      </FormDialog>
    </>
  );

  return (
    <main className="v-main">
      <div className="v-stack">
        <div>
          <Link className="v-sm" href={`/accounts?a=${card.id}`}>← Accounts</Link>
          <h1>{card.name}</h1>
        </div>
        <Billing key={card.id} periods={card.periods} head={head} actions={actions} />
      </div>
    </main>
  );
}
