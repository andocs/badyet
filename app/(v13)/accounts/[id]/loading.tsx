import { Skeleton } from "@/components/v13/kit/skeleton";

export default function Loading() {
  return (
    <main className="v-main" aria-busy="true" aria-label="Loading card">
      <div className="v-stack">
        <Skeleton width={200} height={34} />
        <div className="v-ccols">
          <div className="v-stack">
            <Skeleton height={170} radius={12} />
            <Skeleton height={230} radius={10} />
          </div>
          <div className="v-stack">
            <Skeleton height={220} radius={10} />
            <Skeleton height={190} radius={10} />
          </div>
        </div>
      </div>
    </main>
  );
}
