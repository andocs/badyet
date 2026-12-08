import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Rules">
      <Skeleton width={260} height={40} radius={999} />
      <div className="v-cols">
        <SkelCard rows={5} />
        <Skeleton height={320} />
      </div>
    </SkelPage>
  );
}
