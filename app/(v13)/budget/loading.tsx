import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Budget">
      <Skeleton height={120} />
      <div className="v-cols">
        <div className="v-stack">
          <SkelCard rows={4} />
          <SkelCard rows={3} />
        </div>
        <div className="v-stack">
          <SkelCard rows={2} />
          <SkelCard rows={2} />
        </div>
      </div>
    </SkelPage>
  );
}
