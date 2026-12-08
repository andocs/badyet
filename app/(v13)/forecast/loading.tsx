import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Savings">
      <Skeleton width="min(360px, 100%)" height={48} radius={999} />
      <Skeleton width={240} height={40} radius={999} />
      <Skeleton height={260} />
      <SkelCard rows={4} />
    </SkelPage>
  );
}
