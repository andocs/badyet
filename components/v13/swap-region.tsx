"use client";

import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { SkeletonRow } from "./kit/skeleton";
import { useLinkLoading } from "./link-loading";
import { SkelCard } from "./skeleton-parts";

type Shape = "cards" | "list";

const placeholder = (shape: Shape) => (
  <div className="v-stack v-l" role="status" aria-label="Loading">
    {shape === "cards" ? (
      <>
        <SkelCard rows={2} />
        <SkelCard rows={3} />
      </>
    ) : (
      <div className="v-card">{Array.from({ length: 5 }, (_, i) => <SkeletonRow key={i} />)}</div>
    )}
  </div>
);

function Region({ shape, busy, children }: { shape: Shape; busy: boolean; children: React.ReactNode }) {
  const to = useLinkLoading();
  const path = usePathname();
  // Only a switch within this page: a different page has its own loading screen.
  const loading = busy || to?.pathname === path;
  return (
    <>
      {loading ? placeholder(shape) : null}
      {/* Kept mounted while hidden, so what was typed or opened is not lost. */}
      <div className={loading ? "v-swaphide" : "v-swapkeep"}>{children}</div>
    </>
  );
}

/** The part of a page that a tab or filter changes: a skeleton stands in for it until the new view arrives. */
export function SwapRegion({ shape = "cards", busy = false, children }: { shape?: Shape; busy?: boolean; children: React.ReactNode }) {
  return (
    <Suspense fallback={children}>
      <Region shape={shape} busy={busy}>{children}</Region>
    </Suspense>
  );
}
