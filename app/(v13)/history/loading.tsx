import { Skeleton } from "@/components/v13/kit/skeleton";

export default function Loading() {
  return (
    <main className="v-main" role="status" aria-label="Loading">
      <div className="v-stack">
        <Skeleton width="min(220px, 55%)" height={34} />
        <Skeleton width="min(480px, 100%)" height={48} radius={999} />
        <Skeleton height={150} />
        <div className="v-hgrid">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={220} />)}
        </div>
      </div>
    </main>
  );
}
