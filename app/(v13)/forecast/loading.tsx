import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Forecast">
      <Skeleton width={240} height={40} radius={999} />
      <Skeleton height={260} />
      <SkelCard rows={4} />
    </SkelPage>
  );
}
