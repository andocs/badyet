import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Debts">
      <Skeleton width="min(360px, 100%)" height={48} radius={999} />
      <Skeleton height={130} />
      <div className="v-grid2">
        <Skeleton height={150} />
        <Skeleton height={150} />
      </div>
      <SkelCard rows={3} />
    </SkelPage>
  );
}
