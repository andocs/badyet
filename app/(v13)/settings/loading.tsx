import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Settings">
      <SkelCard rows={2} />
      <SkelCard rows={3} />
      <SkelCard rows={2} />
    </SkelPage>
  );
}
