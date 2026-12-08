import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Loans">
      <Skeleton height={130} />
      <div className="v-grid2">
        <Skeleton height={150} />
        <Skeleton height={150} />
      </div>
      <SkelCard rows={3} />
    </SkelPage>
  );
}
