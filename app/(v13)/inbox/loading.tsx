import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Inbox">
      <Skeleton width={220} height={40} radius={999} />
      <SkelCard rows={6} />
    </SkelPage>
  );
}
