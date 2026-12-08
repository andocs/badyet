import { Skeleton } from "@/components/v13/kit/skeleton";
import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

// Shown at once while a page's data loads, so tapping a tab always responds straight away. Shaped like Now.
export default function Loading() {
  return (
    <SkelPage label="Now">
      <Skeleton height={190} />
      <div className="v-grid2">
        <SkelCard rows={3} />
        <SkelCard rows={3} />
      </div>
    </SkelPage>
  );
}
