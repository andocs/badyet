import type { ReactNode } from "react";
import { HideAmounts } from "../hide-amounts";

/** A band's big amount with the show/hide eye right beside it. */
export function HeroAmount({ children }: { children: ReactNode }) {
  return (
    <div className="v-eyerow">
      {children}
      <HideAmounts className="v-eye" iconOnly />
    </div>
  );
}
