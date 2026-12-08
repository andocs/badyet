/** A shimmering block that stands where content is loading. */
export function Skeleton({ width = "100%", height = 16, radius }: { width?: number | string; height?: number | string; radius?: number }) {
  return <span className="v-skel" aria-hidden="true" style={{ width, height, borderRadius: radius }} />;
}

/** A loading list row: avatar, two lines and an amount. */
export function SkeletonRow() {
  return (
    <div className="v-skelrow" role="status" aria-label="Loading">
      <Skeleton width={40} height={40} radius={999} />
      <div>
        <Skeleton width="60%" height={14} />
        <Skeleton width="35%" height={10} />
      </div>
      <Skeleton width={72} height={16} />
    </div>
  );
}
