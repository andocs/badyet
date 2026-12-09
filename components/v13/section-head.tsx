"use client";

import Link from "next/link";
import { LinkPending } from "./link-pending";

const SECTIONS = {
  Savings: [{ value: "/funds", label: "Funds" }, { value: "/forecast", label: "Forecast" }],
  Debts: [{ value: "/installments", label: "Loans" }, { value: "/lending", label: "Lending" }],
};

/** The top of the Savings and Debts pages: title, the page's main button on the right, and the tabs for its two pages. */
export function SectionHead({ title, tab, description, action }: { title: keyof typeof SECTIONS; /** The route of the page shown. */ tab: string; description?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="v-stack">
      <div className="v-sechead">
        <div>
          <h1>{title}</h1>
          {description ? <div className="v-lbl">{description}</div> : null}
        </div>
        {action}
      </div>
      <div className="v-tabs2" role="tablist" aria-label={`${title} pages`}>
        {SECTIONS[title].map((s) => (
          <Link key={s.value} href={s.value} className="v-tab2" role="tab" aria-selected={s.value === tab}>{s.label}<LinkPending /></Link>
        ))}
      </div>
    </div>
  );
}
