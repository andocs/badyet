import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Debts">
      <Skeleton width="min(360px, 100%)" height={48} radius={999} />
      <div className="v-lend2">
        <SkelCard rows={4} />
        <SkelCard rows={3} />
      </div>
    </SkelPage>
  );
}
