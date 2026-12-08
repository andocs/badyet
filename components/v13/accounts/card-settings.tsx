"use client";

import { useState } from "react";
import { cycleInfo, ordinal } from "@/lib/cards/billing";
import type { Card } from "@/lib/cards/load";
import { DEFAULT_WARN_PCT, DUE_SOON } from "@/lib/cards/reminders";
import type { IsoDate } from "@/lib/domain/dates";
import { money, parsePesos } from "@/lib/domain/money";
import { AmountField } from "@/components/v13/kit/amount-field";
import { SlideSwitch } from "@/components/v13/kit/slide-switch";
import { Stepper } from "@/components/v13/kit/stepper";
import { Money } from "@/components/v13/money";
import { Pick } from "@/components/v13/pick";
import { DatePicker } from "@/components/v13/pickers";

const LEVELS = [50, 70, 80, 90];
const DAYS = [{ value: "", label: "Not set" }, ...Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: ordinal(i + 1) }))];
const pesos = (n: number | null) => (n === null ? "" : (n / 100).toFixed(2));

function Toggle({ label, hint, on, onChange }: { label: string; hint: React.ReactNode; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="v-row v-sp">
      <div>
        <b className="v-sm">{label}</b>
        <div className="v-xs v-muted">{hint}</div>
      </div>
      <button type="button" className="v-sw" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />
    </div>
  );
}

/** The fields of the Card settings sheet. What is chosen goes to the form in hidden inputs. */
export function CardSettingsFields({ card, today }: { card: Card; today: IsoDate }) {
  const [limit, setLimit] = useState(pesos(card.limit));
  const [editLimit, setEditLimit] = useState(card.limit === null);
  const [statement, setStatement] = useState(card.statementDay?.toString() ?? "");
  const [due, setDue] = useState(card.dueDay?.toString() ?? "");
  const [warnOn, setWarnOn] = useState(card.warnOn);
  const [pct, setPct] = useState(card.warnPct ?? DEFAULT_WARN_PCT);
  const [other, setOther] = useState(!LEVELS.includes(card.warnPct ?? DEFAULT_WARN_PCT));
  const [remindDue, setRemindDue] = useState(card.remindDue);
  const [targetOn, setTargetOn] = useState(card.target !== null);
  const [target, setTarget] = useState(pesos(card.target));
  const [counted, setCounted] = useState(card.targetSince ? "date" : "period");
  const [since, setSince] = useState<string>(card.targetSince ?? today);

  const limitValue = parsePesos(limit);
  const cycle = statement && due ? cycleInfo(today, Number(statement), Number(due)) : null;
  return (
    <>
      <input type="hidden" name="account" value={card.id} />
      <input type="hidden" name="statementDay" value={statement} />
      <input type="hidden" name="dueDay" value={due} />
      {/* The default level is sent empty, so saving works before the goal columns exist. */}
      <input type="hidden" name="warnPct" value={pct === DEFAULT_WARN_PCT ? "" : pct} />
      <input type="hidden" name="warnOn" value={warnOn ? "1" : "0"} />
      <input type="hidden" name="remindDue" value={remindDue ? "1" : "0"} />
      <input type="hidden" name="targetOn" value={targetOn ? "1" : "0"} />
      <input type="hidden" name="spendTarget" value={targetOn ? target : ""} />
      <input type="hidden" name="targetSince" value={targetOn && counted === "date" ? since : ""} />

      {editLimit ? (
        <AmountField label="Credit limit (₱)" name="creditLimit" value={limit} onChange={setLimit} />
      ) : (
        <>
          <input type="hidden" name="creditLimit" value={limit} />
          <button type="button" className="v-hero v-limitband" onClick={() => setEditLimit(true)}>
            <span className="v-xs">Credit limit</span>
            <span className="v-big">{limitValue === undefined ? "Not set" : <Money value={limitValue} />}</span>
            <span className="v-xs">Tap to change</span>
          </button>
        </>
      )}

      <div className="v-csec">
        <h3>Billing cycle</h3>
        <div className="v-two">
          <div className="v-field">
            <span className="v-flab">Statement day</span>
            <Pick label="Statement day" value={statement} options={DAYS} onChange={setStatement} />
          </div>
          <div className="v-field">
            <span className="v-flab">Due day</span>
            <Pick label="Due day" value={due} options={DAYS} onChange={setDue} />
          </div>
        </div>
        {cycle ? (
          <>
            <div className="v-strip" aria-hidden="true">
              <i style={{ left: `${((cycle.longest - cycle.toPay) * 100) / cycle.longest}%` }} />
              <span className="v-pill v-ok" style={{ left: 0 }}>Statement {ordinal(Number(statement))}</span>
              <span className="v-pill v-warn" style={{ right: 0 }}>Due {ordinal(Number(due))}</span>
            </div>
            <div className="v-xs v-muted">You get {cycle.toPay} days to pay each statement. Buying right after the {ordinal(Number(statement))} gives up to {cycle.longest} days.</div>
          </>
        ) : null}
      </div>

      <div className="v-csec">
        <h3>Alerts</h3>
        <Toggle label="Warn me near the limit" on={warnOn} onChange={setWarnOn} hint={limitValue === undefined ? "Needs a credit limit" : <>When <Money value={money(Math.round((limitValue * pct) / 100))} /> of it is used</>} />
        {warnOn ? (
          <>
            <div className="v-chips" role="group" aria-label="Warning level">
              {LEVELS.map((n) => (
                <button key={n} type="button" className="v-btn v-sm v-pchip" aria-pressed={!other && pct === n} onClick={() => { setOther(false); setPct(n); }}>{n}%</button>
              ))}
              <button type="button" className="v-btn v-sm v-pchip" aria-pressed={other} onClick={() => setOther(true)}>Other</button>
            </div>
            {other ? <Stepper label="Warn at" value={pct} onChange={setPct} min={1} max={100} suffix="%" /> : null}
          </>
        ) : null}
        <Toggle label="Remind me before the due date" on={remindDue} onChange={setRemindDue} hint={`${DUE_SOON} days before`} />
      </div>

      <div className="v-csec">
        <h3>Spend target</h3>
        <Toggle label="Track a target" on={targetOn} onChange={setTargetOn} hint={card.target === null ? "For rewards or an annual fee waiver" : <><Money value={money(card.towardTarget)} /> charged toward it so far</>} />
        {targetOn ? (
          <>
            <AmountField label="Amount (₱)" value={target} onChange={setTarget} />
            <SlideSwitch label="Counted" value={counted} onChange={setCounted} options={[{ value: "period", label: "Each period" }, { value: "date", label: "From a date" }]} />
            {counted === "date" ? <DatePicker label="Count the target from" value={since} onChange={setSince} /> : null}
          </>
        ) : null}
      </div>
    </>
  );
}
