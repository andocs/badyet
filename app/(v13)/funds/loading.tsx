import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Savings">
      <Skeleton width="min(360px, 100%)" height={48} radius={999} />
      <div className="v-cols5">
        <SkelCard rows={4} />
        <div className="v-card v-stack">
          {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} height={46} />)}
        </div>
      </div>
    </SkelPage>
  );
}
