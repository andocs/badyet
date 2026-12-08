import { Skeleton, SkeletonRow } from "./kit/skeleton";

/** The frame of a loading page: its title block, then the page's own shape. */
export function SkelPage({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <main className="v-main" aria-busy="true" aria-label={`Loading ${label}`}>
      <div className="v-stack v-l">
        <Skeleton width="min(260px, 60%)" height={34} />
        {children}
      </div>
    </main>
  );
}

/** A card with a heading and some list rows. */
export function SkelCard({ rows = 3 }: { rows?: number }) {
  return (
    <div className="v-card">
      <Skeleton width="40%" height={20} />
      {Array.from({ length: rows }, (_, i) => <SkeletonRow key={i} />)}
    </div>
  );
}
