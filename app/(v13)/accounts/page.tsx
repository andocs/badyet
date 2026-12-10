import Link from "next/link";
import { stableColor } from "@/lib/accounts/order";
import { ACCOUNT_COLORS, ACCOUNT_KINDS, cardView, creditAvailable, creditOwed } from "@/lib/accounts/v13";
import { isoDate } from "@/lib/domain/dates";
import { formatPesos, money, sum, type Money as MoneyValue } from "@/lib/domain/money";
import { balanceNow } from "@/lib/engine/balances";
import { shortDate } from "@/lib/now/format";
import { manilaDate } from "@/lib/now/summary";
import { createClient } from "@/lib/supabase/server";
import { FormDialog, QrViewer, RemoveQr } from "@/components/v13/form-dialog";
import { AccountsBoard, ActivityList } from "@/components/v13/accounts/board";
import { AccountFields, MoveFields, QrDrop, ReconcileFields, type MoveAccount } from "@/components/v13/accounts/forms";
import { sinceCheck } from "@/lib/accounts/since";
import { Money } from "@/components/v13/money";
import { cardDue } from "@/lib/cards/billing";
import { loadCards } from "@/lib/cards/load";
import { PayMenu } from "@/components/v13/accounts/card-pay";
import { addAccount, editAccount, moveMoney, reconcileAccount, removeQr, uploadQr } from "./actions";
import { HeroAmount } from "@/components/v13/hero-eye";
import { V13Icon } from "@/components/v13/icons";

export const metadata = { title: "Accounts · Bad(yet)" };

interface AccountRow { id: string; name: string; kind: string; institution: string | null; last4: string | null; color: string | null; receive_qr_path: string | null; credit_limit: number | null }
interface AnchorRow { account_id: string; as_of: string; amount: number }
interface TxnRow { id: string; account_id: string; occurred_at: string; amount: number; merchant: string | null; kind: string; status: "pending" | "confirmed" | "ignored" }

const COLORS = ["#2F5BD7", "#087A5A", "#B03030", "#7A3FB8", "#0F7A95", "#B83A86"];
const KIND_NAME: Record<string, string> = { ewallet: "E-wallet", debit: "Debit", savings: "Savings", credit: "Credit card", cash: "Cash" };

export default async function Accounts({ searchParams }: { searchParams: Promise<{ a?: string }> }) {
  const supabase = await createClient();
  if (!supabase) return <p className="v-main">Supabase is not configured.</p>;
  const { a: selectedParam } = await searchParams;

  const [acctRes, anchorRes, fundRes] = await Promise.all([
    supabase.from("accounts").select("id, name, kind, institution, last4, color, receive_qr_path, credit_limit").is("archived_at", null).order("sort").order("created_at"),
    supabase.from("balance_anchors").select("account_id, as_of, amount"),
    supabase.from("funds").select("name, linked_account_id").is("archived_at", null).not("linked_account_id", "is", null),
  ]);
  const accounts = (acctRes.data ?? []) as AccountRow[];
  const anchors = (anchorRes.data ?? []) as AnchorRow[];
  const fundOf = new Map(((fundRes.data ?? []) as { name: string; linked_account_id: string }[]).map((f) => [f.linked_account_id, f.name]));
  const earliest = anchors.map((x) => x.as_of).sort()[0];
  const txRes = earliest ? await supabase.from("transactions").select("id, account_id, occurred_at, amount, merchant, kind, status").neq("status", "ignored").gte("occurred_at", earliest) : { data: [] };
  const txns = (txRes.data ?? []) as TxnRow[];

  const view = accounts.map((a, i) => {
    const mine = anchors.filter((x) => x.account_id === a.id);
    const latest = [...mine].sort((x, y) => y.as_of.localeCompare(x.as_of))[0];
    const own = txns.filter((t) => t.account_id === a.id);
    const balance = balanceNow(mine.map((x) => ({ asOf: x.as_of, amount: money(x.amount) })), own.map((t) => ({ occurredAt: t.occurred_at, amount: money(t.amount), status: t.status })));
    return { ...a, color: a.color ?? stableColor(a.id, COLORS), balance, latest, own, fund: fundOf.get(a.id) ?? null };
  });
  const selected = view.find((v) => v.id === selectedParam) ?? view[0] ?? null;
  const spending = view.filter((v) => !v.fund);
  const funds = view.filter((v) => v.fund);
  const owned = (list: typeof view) => sum(list.filter((v) => v.kind !== "credit").map((v) => v.balance));
  const pendingTotal = txns.filter((t) => t.status === "pending").length;

  // Every panel is on the page (so choosing a card is instant), so every QR gets its short-lived link.
  const qrUrls: Record<string, string | null> = {};
  await Promise.all(
    view.filter((v) => v.receive_qr_path).map(async (v) => {
      const signed = await supabase.storage.from("account-qr").createSignedUrl(v.receive_qr_path!, 300);
      qrUrls[v.id] = signed.data?.signedUrl ?? null;
    }),
  );

  // Move money offers a card's unpaid statement as a quick amount.
  const cards = view.some((v) => v.kind === "credit") ? (await loadCards(supabase, isoDate(manilaDate(new Date().toISOString())))).cards : [];
  const statementOf = (id: string) => cards.find((c) => c.id === id)?.periods.find((p) => !p.open)?.remaining ?? null;
  const dueOf = (id: string) => { const c = cards.find((x) => x.id === id); return cardDue(c?.periods ?? [], c?.owed ?? 0); };
  const moveAccounts: MoveAccount[] = view.map((v) => ({ id: v.id, name: v.name, kind: v.kind, color: v.color, balance: v.balance, statement: statementOf(v.id) }));

  return (
    <main className="v-main">
      <div className="v-stack">
        <div className="v-row v-sp v-wrap">
          <div>
            <h1>Accounts</h1>
            <div className="v-lbl">Tap a card for its details.</div>
          </div>
          <div className="v-row v-wrap">
            <FormDialog trigger="+ Add account" title="Add account" sub="The card below updates as you type" icon="+" action={addAccount} submitLabel="Add account" done="Account added.">
              <AccountFields colors={ACCOUNT_COLORS} kinds={ACCOUNT_KINDS} />
            </FormDialog>
            {view.length >= 2 ? (
              <FormDialog trigger="Move money" title="Move money" sub="Counts as a transfer, not income or an expense" icon="⇄" color="#7A3FB8" action={moveMoney} submitLabel="Move money" done="Money moved.">
                <MoveFields accounts={moveAccounts} />
              </FormDialog>
            ) : null}
          </div>
        </div>

        <section className="v-hero">
          <div className="v-row v-sp v-wrap">
            <div>
              <div className="v-lbl">What I have right now</div>
              <HeroAmount>
                <div className="v-big v-xl num">{formatPesos(owned(view))}</div>
              </HeroAmount>
            </div>
            <div className="v-row v-wrap" style={{ gap: 8 }}>
              <span className="v-pill">Spending <Money value={owned(spending)} /></span>
              {funds.length > 0 ? <span className="v-pill">Funds <Money value={owned(funds)} /></span> : null}
              {pendingTotal > 0 ? <Link href="/inbox" className="v-pill v-warn">{pendingTotal} pending in Inbox</Link> : null}
            </div>
          </div>
        </section>

        {view.length === 0 ? (
          <div className="v-note">No accounts yet. Add your first one to start tracking balances.</div>
        ) : (
          <AccountsBoard
            initial={selected?.id ?? null}
            linked={view.some((v) => v.id === selectedParam)}
            items={view.map((v) => ({ id: v.id, kind: v.kind, fund: !!v.fund, name: v.name, color: v.color, face: <CardFace v={v} />, panel: <Panel selected={v} qrUrl={qrUrls[v.id] ?? null} accounts={moveAccounts} due={dueOf(v.id)} /> }))}
          />
        )}
      </div>
    </main>
  );
}

type View = {
  id: string; name: string; kind: string; institution: string | null; receive_qr_path: string | null; last4: string | null; color: string; balance: MoneyValue; credit_limit: number | null;
  latest: AnchorRow | undefined; own: TxnRow[]; fund: string | null;
};

function CardFace({ v }: { v: View }) {
  const owed = v.kind === "credit";
  const avail = owed ? creditAvailable(v.balance, v.credit_limit === null ? null : money(v.credit_limit)) : null;
  const sub: React.ReactNode = owed ? (avail !== null ? <>Available <Money value={avail} /></> : "owed") : v.latest ? `Confirmed ${shortDate(isoDate(manilaDate(v.latest.as_of)))}` : "No balance set yet";
  return (
    <>
      <span className="v-an"><span>{v.name}</span>{v.fund ? <span className="v-tagx">Fund</span> : null}</span>
      <span className="v-ak">{v.kind}{v.last4 ? ` ·· ${v.last4}` : ""}</span>
      <span className="v-ab"><Money value={owed ? creditOwed(v.balance) : v.balance} />{owed ? " owed" : ""}</span>
      <span className="v-as">{sub}</span>
    </>
  );
}


/** One account's details: the balance and the sum behind it, what to do with it, recent activity, edit and the receive QR. */
function Panel({ selected, qrUrl, accounts, due }: { selected: View; qrUrl: string | null; accounts: MoveAccount[]; due: { amount: number; month: string | null } }) {
  const limit = selected.credit_limit === null ? null : money(selected.credit_limit);
  const card = cardView(selected.kind, selected.balance, limit);
  const since = sinceCheck(selected.own, selected.latest?.as_of ?? null);
  const checked = selected.latest ? shortDate(isoDate(manilaDate(selected.latest.as_of))) : null;
  const used = card.owed && limit ? Math.floor((card.figure * 100) / limit) : null;
  const kind = `${KIND_NAME[selected.kind] ?? selected.kind}${selected.last4 ? ` ·· ${selected.last4}` : ""}`;
  // A card is shown as what you owe, so its amounts are turned around (and a zero stays a plain zero).
  const turn = (amount: MoneyValue) => money(card.flip(amount) || 0);
  const proof = (
    <div className="v-calc">
      <div className="v-r"><span className="v-muted">{checked ? `Confirmed ${checked}` : "No balance set yet"}</span><Money value={turn(money(selected.latest?.amount ?? 0))} /></div>
      <div className="v-r"><span className="v-muted">{card.owed ? "Charged since" : "Money out since"}</span><Money value={turn(since.out)} /></div>
      <div className="v-r"><span className="v-muted">{card.owed ? "Paid since" : "Money in since"}</span><Money value={turn(since.in)} /></div>
      {since.pending !== null ? <div className="v-r v-warnt"><span>Pending, not counted yet</span><Money value={turn(since.pending)} signed /></div> : null}
    </div>
  );
  const reconcile = (trigger: string, className: string) => (
    <FormDialog trigger={trigger} triggerClassName={className} title={`Reconcile ${selected.name}`} sub={`${kind}${checked ? ` · last confirmed ${checked}` : ""}`} color={selected.color} action={reconcileAccount} submitLabel="Save balance" done="Balance saved.">
      <input type="hidden" name="account" value={selected.id} />
      <ReconcileFields credit={card.owed} app={card.figure}>{proof}</ReconcileFields>
    </FormDialog>
  );

  return (
    <>
      <div className="v-ahead">
        <span className="v-av" style={{ background: selected.color }} aria-hidden="true">{selected.name[0]}</span>
        <div className="v-grow">
          <h2>{selected.name}</h2>
          <div className="v-xs v-muted">{kind}{selected.fund ? ` · linked to ${selected.fund} fund` : ""}</div>
        </div>
        {card.owed ? (
          <Link className="v-iconbtn v-s" href={`/accounts/${selected.id}`} aria-label="Billing periods" title="Billing periods"><V13Icon name="calendar" /></Link>
        ) : null}
        <FormDialog trigger={<><V13Icon name="edit" /><span className="v-sr">Edit account</span></>} triggerClassName="v-iconbtn v-s" title={`Edit ${selected.name}`} sub={kind} icon="✎" color={selected.color} action={editAccount} submitLabel="Save" done="Account saved.">
          <AccountFields colors={ACCOUNT_COLORS} account={{ id: selected.id, name: selected.name, kind: selected.kind, institution: selected.institution, last4: selected.last4, color: selected.color, figure: card.owed ? `${formatPesos(card.figure)} owed` : formatPesos(card.figure) }} />
        </FormDialog>
      </div>

      <div className="v-abal">
        <div className="v-lbl">{card.word.now}</div>
        <div className="v-abig"><Money value={card.figure} /></div>
        {!card.owed ? proof : (
          <>
            {used !== null ? (
              <>
                <div className="v-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, used)}%` }} /></div>
                <div className="v-xs v-muted">{used}% of <Money value={limit!} /> · <Money value={card.available!} /> available</div>
              </>
            ) : null}
            {since.pending !== null ? <div className="v-xs v-warnt">Pending, not counted yet: <Money value={turn(since.pending)} signed /></div> : null}
          </>
        )}
      </div>

      <div className="v-abtns">
        {card.owed ? (
          <>
            {accounts.some((a) => a.kind !== "credit") ? <PayMenu cardId={selected.id} due={due} /> : null}
            {reconcile("Reconcile", "v-btn v-sm")}
          </>
        ) : (
          <>
            {reconcile("Reconcile with real balance", "v-btn v-sm v-pri")}
            {accounts.length >= 2 ? (
              <FormDialog trigger="Move money" triggerClassName="v-btn v-sm" title="Move money" sub="Counts as a transfer, not income or an expense" icon="⇄" color="#7A3FB8" action={moveMoney} submitLabel="Move money" done="Money moved.">
                <MoveFields accounts={accounts} initialFrom={selected.id} />
              </FormDialog>
            ) : null}
          </>
        )}
      </div>

      <ActivityList
        since={checked}
        rows={since.rows.map((t) => ({ id: t.id, date: shortDate(isoDate(manilaDate(t.occurred_at))), label: t.merchant ?? (t.kind === "transfer" ? "Transfer" : "Transaction"), amount: t.amount }))}
      />

      <div className="v-aline">
        {qrUrl ? (
          <div className="v-qrimg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrUrl} alt={`Receive QR for ${selected.name}`} />
          </div>
        ) : null}
        <div className="v-grow">
          <b>Receive QR</b>
          <div className="v-xs v-muted">
            {qrUrl ? "Saved so you can show it when someone pays you. Only the receive QR, never a card number." : selected.fund ? "Fund accounts rarely take payments, so no QR needed." : "Nothing saved yet. PNG, JPEG or WebP, up to 1 MB."}
          </div>
        </div>
        <div className="v-row v-wrap" style={{ gap: 8 }}>
          {qrUrl ? (
            <QrViewer url={qrUrl} caption={selected.name}>
              <QrUpload account={selected} trigger="Replace" />
              <RemoveQr account={selected.id} name={selected.name} action={removeQr} />
            </QrViewer>
          ) : null}
          <QrUpload account={selected} trigger={qrUrl ? "Replace" : "Add a QR image"} />
          {qrUrl ? <RemoveQr account={selected.id} name={selected.name} action={removeQr} /> : null}
        </div>
      </div>
    </>
  );
}

function QrUpload({ account, trigger }: { account: View; trigger: string }) {
  return (
    <FormDialog trigger={trigger} triggerClassName="v-btn v-sm" title="Receive QR" sub={account.name} icon="▦" color="#0F7A95" action={uploadQr} submitLabel="Upload" done="QR image saved." progress="Uploading the image…">
      <QrDrop account={account.id} />
    </FormDialog>
  );
}
