"use client";

import { useState } from "react";
import { formatPesos, money, parsePesos } from "@/lib/domain/money";
import { addPerson, newItem, preview, removePerson, summaryText, type BillDraft, type DraftDiscount, type DraftItem, type DraftPerson } from "@/lib/split/draft";
import { useToast } from "../feedback";
import { Stepper } from "../kit/stepper";
import { Chips, DueChips, SwitchRow } from "./parts";

const COLORS = ["#087A5A", "#2F5BD7", "#7A3FB8", "#B83A86", "#C2490A", "#0F7A95", "#8A6100", "#B03030"];
const peso = (c: number) => `${c < 0 ? "−" : ""}${formatPesos(money(Math.abs(c)))}`;
const cents = (t: string) => parsePesos(t.trim()) ?? 0;

function Field({ label, value, onChange, decimal, width }: { label: string; value: string; onChange: (v: string) => void; decimal?: boolean; width?: number }) {
  return (
    <label className="v-field" style={width ? { width, flex: "none" } : { flex: 1, minWidth: 0 }}>
      <span className="v-flab">{label}</span>
      <input value={value} maxLength={80} autoComplete="off" inputMode={decimal ? "decimal" : undefined} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** The bill splitter, living inside a sheet. `total` is the amount typed above, in centavos, or null while it is not readable. */
export function Splitter({ draft, onChange, total, onUseTotal, pastPeople, today, paydays }: {
  draft: BillDraft;
  onChange: (d: BillDraft) => void;
  total: number | null;
  onUseTotal: (centavos: number) => void;
  pastPeople: string[];
  today: string;
  paydays: { first: number; second: number } | null;
}) {
  const [step, setStep] = useState(0);
  const [view, setView] = useState("item");
  const [focus, setFocus] = useState("p1");
  const [open, setOpen] = useState<Record<string, boolean>>({ p1: true });
  const toast = useToast();

  const names = draft.mode === "items" ? ["People", "Items", "Charges", "Summary"] : ["People", "Summary"];
  const at = Math.min(step, names.length - 1);
  const bill = preview(draft, total ?? 0);
  const r = bill.result;

  const set = (part: Partial<BillDraft>) => onChange({ ...draft, ...part });
  const setPerson = (id: string, part: Partial<DraftPerson>) => set({ people: draft.people.map((p) => (p.id === id ? { ...p, ...part } : p)) });
  const setItem = (n: number, part: Partial<DraftItem>) => set({ items: draft.items.map((it, i) => (i === n ? { ...it, ...part } : it)) });
  const setDiscount = (n: number, part: Partial<DraftDiscount>) => set({ discounts: draft.discounts.map((d, i) => (i === n ? { ...d, ...part } : d)) });
  const toggleWho = (n: number, id: string) => {
    const who = { ...draft.items[n]!.who };
    if (who[id]) delete who[id];
    else who[id] = 1;
    setItem(n, { who });
  };
  const nameOf = (id: string) => draft.people.find((p) => p.id === id)?.name || "?";
  const av = (id: string) => {
    const i = draft.people.findIndex((p) => p.id === id);
    return <span className="v-ini" style={{ background: COLORS[Math.max(0, i) % COLORS.length] }} aria-hidden="true">{(nameOf(id)[0] ?? "?").toUpperCase()}</span>;
  };
  const known = pastPeople.filter((n) => !draft.people.some((p) => p.name.trim().toLowerCase() === n.toLowerCase())).slice(0, 6);

  const people = () => (
    <>
      <Chips label="How to split" value={draft.mode} onPick={(mode) => set({ mode: mode as BillDraft["mode"] })} options={[{ value: "equal", label: "Split equally" }, { value: "items", label: "By item" }, { value: "shares", label: "By shares" }, { value: "percent", label: "By %" }, { value: "amount", label: "By amount" }]} />
      {draft.people.map((p, i) => (
        <div key={p.id} className="v-prow">
          {av(p.id)}
          <Field label={i ? "Name" : "This is you"} value={p.name} onChange={(name) => setPerson(p.id, { name })} />
          {draft.mode === "shares" ? <div className="v-sharestp"><Stepper label={`Shares for ${p.name}`} value={p.shares} min={0} max={99} onChange={(shares) => setPerson(p.id, { shares })} /></div> : null}
          {draft.mode === "percent" ? <Field label="%" width={90} decimal value={p.percent} onChange={(percent) => setPerson(p.id, { percent })} /> : null}
          {draft.mode === "amount" ? <Field label="Owes" width={120} decimal value={p.amount} onChange={(amount) => setPerson(p.id, { amount })} /> : null}
          {i ? <button type="button" className="v-mini" aria-label={`Remove ${p.name || "this person"}`} onClick={() => onChange(removePerson(draft, p.id))}>✕</button> : null}
        </div>
      ))}
      <div className="v-cats v-tight">
        <button type="button" onClick={() => onChange(addPerson(draft))}>+ Add person</button>
        {known.map((n) => <button key={n} type="button" onClick={() => onChange(addPerson(draft, n))}>+ {n}</button>)}
      </div>
      {draft.mode === "items" ? (
        <div className="v-sec">
          <div className="v-kitlab">Senior or PWD discount for</div>
          <div className="v-faces">
            {draft.people.map((p) => <button key={p.id} type="button" className="v-face" aria-pressed={p.senior} onClick={() => setPerson(p.id, { senior: !p.senior })}>{av(p.id)}<span>{p.name}</span></button>)}
          </div>
        </div>
      ) : null}
    </>
  );

  const lineOf = (it: DraftItem) => cents(it.price) * it.qty;
  const items = () => {
    const who = draft.people.find((p) => p.id === focus) ?? draft.people[0]!;
    const top = <Chips label="View" value={view} onPick={setView} options={[{ value: "item", label: "Item by item" }, { value: "person", label: "Person by person" }]} />;
    if (view === "person") {
      return (
        <>
          {top}
          <div className="v-peeps">
            {draft.people.map((p, i) => <button key={p.id} type="button" className="v-peep" aria-pressed={p.id === who.id} onClick={() => setFocus(p.id)}>{av(p.id)}<span>{p.name}</span><small>{peso(r.people[i]!.base)}</small></button>)}
          </div>
          <div className="v-xs v-muted">Tap what {who.id === draft.people[0]!.id ? "you" : who.name} had</div>
          {draft.items.map((it, n) => (
            <button key={n} type="button" className="v-itm v-pickitm" aria-pressed={!!it.who[who.id]} onClick={() => toggleWho(n, who.id)}>
              <span className="v-row v-sp"><b>{it.name || "Item"}{it.qty > 1 ? ` ×${it.qty}` : ""}</b><b className="v-num">{peso(lineOf(it))}</b></span>
              <span className="v-each">{it.who[who.id] ? "✓ Included" : "Not included"} · {draft.people.filter((p) => it.who[p.id]).length} sharing</span>
            </button>
          ))}
        </>
      );
    }
    return (
      <>
        {top}
        {draft.items.map((it, n) => {
          const takers = draft.people.filter((p) => it.who[p.id]);
          const portions = takers.reduce((a, p) => a + it.who[p.id]!, 0);
          return (
            <div key={n} className="v-itm">
              <div className="v-prow">
                <Field label="Item" value={it.name} onChange={(name) => setItem(n, { name })} />
                <Field label="Each" width={104} decimal value={it.price} onChange={(price) => setItem(n, { price })} />
                <button type="button" className="v-mini" aria-label={`Remove ${it.name || "item"}`} onClick={() => set({ items: draft.items.filter((_, i) => i !== n) })}>✕</button>
              </div>
              <Stepper label="Quantity" value={it.qty} min={1} max={99} onChange={(qty) => setItem(n, { qty })} />
              <div className="v-faces">
                {draft.people.map((p) => (
                  <button key={p.id} type="button" className="v-face" aria-pressed={!!it.who[p.id]} onClick={() => toggleWho(n, p.id)}>
                    {av(p.id)}<span>{p.name}</span>{(it.who[p.id] ?? 0) > 1 ? <em>{it.who[p.id]}×</em> : null}
                  </button>
                ))}
              </div>
              <div className="v-each">
                <span>{!takers.length ? "Nobody yet: tap who had it" : takers.length === 1 ? `All ${takers[0]!.name}: ${peso(lineOf(it))}` : `${takers.length} people · about ${peso(Math.round(lineOf(it) / portions))} a portion`}</span>
                <span className="v-row" style={{ gap: 6 }}>
                  <button type="button" className="v-mini" onClick={() => setItem(n, { who: Object.fromEntries(draft.people.map((p) => [p.id, it.who[p.id] || 1])) })}>Everyone</button>
                  {takers.length ? (
                    <button type="button" className="v-mini" onClick={() => { const least = [...takers].sort((a, b) => it.who[a.id]! - it.who[b.id]!)[0]!.id; setItem(n, { who: { ...it.who, [least]: it.who[least]! + 1 } }); }}>+ portion</button>
                  ) : null}
                </span>
              </div>
            </div>
          );
        })}
        <div className="v-cats v-tight"><button type="button" onClick={() => set({ items: [...draft.items, newItem()] })}>+ Add item</button></div>
      </>
    );
  };

  const charges = () => (
    <>
      <div className="v-row v-sp v-wrap" style={{ gap: 8 }}>
        <b>Service charge</b>
        <Chips label="Service charge type" value={draft.serviceType} onPick={(v) => set({ serviceType: v as "pct" | "amt" })} options={[{ value: "pct", label: "Percent" }, { value: "amt", label: "Flat amount" }]} />
      </div>
      {draft.serviceType === "pct" ? (
        <>
          <Stepper label="Percent of the food" suffix="%" value={draft.servicePercent} min={0} max={100} onChange={(servicePercent) => set({ servicePercent })} />
          <div className="v-row v-sp v-wrap" style={{ gap: 8 }}>
            <span className="v-xs v-muted">Worked on the price</span>
            <Chips label="Worked on the price" value={draft.serviceOn} onPick={(v) => set({ serviceOn: v as "before" | "after" })} options={[{ value: "after", label: "After discounts" }, { value: "before", label: "Before" }]} />
          </div>
        </>
      ) : (
        <>
          <Field label="Service charge as printed" decimal value={draft.serviceAmount} onChange={(serviceAmount) => set({ serviceAmount })} />
          <div className="v-xs v-muted">Shared by what each person ordered.</div>
        </>
      )}
      <div className="v-sec">
        <Field label="Delivery or other fee" decimal value={draft.delivery} onChange={(delivery) => set({ delivery })} />
        <Chips label="How the fee is split" value={draft.deliveryHow} onPick={(v) => set({ deliveryHow: v as BillDraft["deliveryHow"] })} options={[{ value: "equal", label: "Fee split equally" }, { value: "proportional", label: "By what each ordered" }]} />
        <Field label="Tip" decimal value={draft.tip} onChange={(tip) => set({ tip })} />
        <Chips label="How the tip is split" value={draft.tipHow} onPick={(v) => set({ tipHow: v as BillDraft["tipHow"] })} options={[{ value: "equal", label: "Tip split equally" }, { value: "proportional", label: "By what each ordered" }]} />
      </div>
      <div className="v-sec">
        <h3>Discounts and vouchers</h3>
        {draft.discounts.map((d, n) => (
          <div key={n} className="v-itm">
            <div className="v-prow">
              <Field label="Name" value={d.label} onChange={(label) => setDiscount(n, { label })} />
              <Field label={d.type === "pct" ? "Percent" : "Amount"} width={104} decimal value={d.value} onChange={(value) => setDiscount(n, { value })} />
              <button type="button" className="v-mini" aria-label="Remove discount" onClick={() => set({ discounts: draft.discounts.filter((_, i) => i !== n) })}>✕</button>
            </div>
            <div className="v-row v-wrap" style={{ gap: 8 }}>
              <button type="button" className="v-mini" onClick={() => setDiscount(n, { type: d.type === "pct" ? "amt" : "pct" })}>{d.type === "pct" ? "% off ⇄" : "₱ off ⇄"}</button>
              <Chips label="Who gets it" value={d.scope} onPick={(scope) => setDiscount(n, { scope })} options={[{ value: "all", label: "Whole bill" }, ...draft.people.map((p) => ({ value: p.id, label: p.name }))]} />
            </div>
          </div>
        ))}
        <div className="v-cats v-tight"><button type="button" onClick={() => set({ discounts: [...draft.discounts, { label: "Voucher", type: "amt", value: "", scope: "all" }] })}>+ Discount or voucher</button></div>
      </div>
      <div className="v-sec">
        <SwitchRow title="Round others to whole pesos" hint="You take the odd centavos" on={draft.round} onToggle={() => set({ round: !draft.round })} />
      </div>
    </>
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summaryText(draft, total ?? 0));
      toast("Summary copied");
    } catch {
      toast("Could not copy the summary.", "bad");
    }
  };

  const summary = () => {
    const you = draft.people[0]!.id;
    const kv = (label: string, v: number, key = label) => (v ? <div key={key} className="v-kvl"><span>{label}</span><b className="v-num">{peso(v)}</b></div> : null);
    return (
      <>
        {r.unassigned ? <div className="v-warnb">{peso(Math.abs(r.unassigned))} {r.unassigned > 0 ? "is not assigned to anyone" : "too much is assigned"}.</div> : null}
        {total === null ? <div className="v-warnb">Enter the amount above.</div> : null}
        {draft.mode === "items" && total !== null ? (
          r.total === total ? (
            <div className="v-okb">✓ The items and charges match the amount above.</div>
          ) : (
            <div className="v-warnb">Items and charges come to {peso(r.total)}; the amount above is {peso(total)}. <button type="button" className="v-mini" onClick={() => onUseTotal(r.total)}>Use {peso(r.total)}</button></div>
          )
        ) : null}
        {r.people.map((p) => (
          <div key={p.id} className="v-res">
            <button type="button" aria-expanded={!!open[p.id]} onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))}>
              {av(p.id)}<span>{p.name}</span><b className="v-num">{peso(p.owes)}</b><span aria-hidden="true">{open[p.id] ? "▴" : "▾"}</span>
            </button>
            {open[p.id] ? (
              <div style={{ paddingBottom: 8 }}>
                {p.lines.length ? p.lines.map((l, i) => kv(l.name, l.amount, `line${i}`)) : kv("Share of the bill", p.base)}
                {kv("VAT exemption", -p.vatExempt)}
                {kv("Senior or PWD 20%", -p.senior)}
                {kv("Discounts", -p.discount)}
                {kv("Service charge", p.service)}
                {kv("Delivery or fee", p.delivery)}
                {kv("Tip", p.tip)}
              </div>
            ) : null}
          </div>
        ))}
        <div className="v-sec">
          <h3>Who paid</h3>
          <div className="v-xs v-muted">You paid what is left. Add what others put in.</div>
          <div className="v-row v-sp"><b>You</b><b className="v-num">{peso(r.people[0]!.paid)}</b></div>
          {draft.people.slice(1).map((p) => (
            <div key={p.id} className="v-prow"><span className="v-grow">{p.name}</span><Field label="Paid" width={130} decimal value={p.paid} onChange={(paid) => setPerson(p.id, { paid })} /></div>
          ))}
        </div>
        <div className="v-sec">
          <h3>Settle up</h3>
          {r.settle.length === 0 ? <div className="v-xs v-muted">Everyone is square.</div> : null}
          {r.settle.map((t) =>
            t.to === you ? (
              <div key={`${t.from}${t.to}`} className="v-okb">{nameOf(t.from)} owes you {peso(t.amount)} · goes to Lending</div>
            ) : (
              <div key={`${t.from}${t.to}`} className="v-note2">{t.from === you ? "You owe" : `${nameOf(t.from)} owes`} {nameOf(t.to)} {peso(t.amount)} · shown only, not tracked</div>
            ),
          )}
          <DueChips label="Expect it back by" value={draft.dueOn} today={today} paydays={paydays} onChange={(dueOn) => set({ dueOn })} />
          <div className="v-cats v-tight"><button type="button" onClick={() => void copy()}>Copy summary to send</button></div>
        </div>
      </>
    );
  };

  const body = { People: people, Items: items, Charges: charges, Summary: summary }[names[at] as "People"];
  return (
    // Enter in a field here must not save the sheet around it.
    <div className="v-split" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault(); }}>
      <div className="v-prog">
        {names.map((n, i) => <button key={n} type="button" data-done={i <= at} aria-current={i === at ? "step" : undefined} onClick={() => setStep(i)}><i />{n}</button>)}
      </div>
      <div key={names[at]} className="v-splitbody">{body()}</div>
      <div className="v-row v-sp">
        {at ? <button type="button" className="v-btn v-sm" onClick={() => setStep(at - 1)}>Back</button> : <span />}
        {at < names.length - 1 ? <button type="button" className="v-btn v-sm" onClick={() => setStep(at + 1)}>Next: {names[at + 1]}</button> : null}
      </div>
    </div>
  );
}
