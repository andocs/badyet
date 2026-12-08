import { SkelCard, SkelPage } from "@/components/v13/skeleton-parts";

export default function Loading() {
  return (
    <SkelPage label="Lending">
      <div className="v-lend2">
        <SkelCard rows={4} />
        <SkelCard rows={3} />
      </div>
    </SkelPage>
  );
}
