"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { SlideSwitch } from "./kit/slide-switch";

const SECTIONS = {
  Savings: [{ value: "/funds", label: "Funds" }, { value: "/forecast", label: "Forecast" }],
  Debts: [{ value: "/installments", label: "Loans" }, { value: "/lending", label: "Lending" }],
};

/** The top of the Savings and Debts pages: title, the page's main button on the right, and the switch between its two pages. */
export function SectionHead({ title, tab, description, action }: { title: keyof typeof SECTIONS; /** The route of the page shown. */ tab: string; description?: React.ReactNode; action?: React.ReactNode }) {
  const router = useRouter();
  const [, start] = useTransition();
  // The highlight slides at once, while the other page loads.
  const [at, setAt] = useOptimistic(tab);
  const go = (href: string) => {
    if (href === at) return;
    start(() => {
      setAt(href);
      router.push(href);
    });
  };
  return (
    <div className="v-stack">
      <div className="v-sechead">
        <div>
          <h1>{title}</h1>
          {description ? <div className="v-lbl">{description}</div> : null}
        </div>
        {action}
      </div>
      <div className="v-secswitch"><SlideSwitch label={`${title} pages`} options={SECTIONS[title]} value={at} onChange={go} /></div>
    </div>
  );
}
