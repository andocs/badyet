import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Salary and tax">
      <Skeleton height={150} />
      <div className="v-cols">
        <SkelCard rows={6} />
        <div className="v-stack">
          <SkelCard rows={2} />
          <SkelCard rows={2} />
        </div>
      </div>
    </SkelPage>
  );
}
