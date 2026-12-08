import { HistoryBoard } from "@/components/v13/history/view";
import { isoDate } from "@/lib/domain/dates";
import { loadHistory } from "@/lib/history/months";
import { todayManila } from "@/lib/plans/validate";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "History · Bad(yet)" };

export default async function History() {
  const supabase = await createClient();
  if (!supabase) return <p className="v-main">Supabase is not configured.</p>;
  const data = await loadHistory(supabase, isoDate(todayManila()));
  return (
    <main className="v-main">
      <HistoryBoard data={data} />
    </main>
  );
}
