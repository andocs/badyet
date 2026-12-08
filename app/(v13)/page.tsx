import { NowPage, NowSetup } from "@/components/v13/now";
import { loadNow } from "@/lib/now/load";
import { loadCards } from "@/lib/cards/load";
import { cardReminders } from "@/lib/cards/reminders";
import { loadLinkable } from "@/lib/lending/load";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Now · Bad(yet)" };

export default async function Now() {
  const supabase = await createClient();
  if (!supabase) return <NowSetup reason="no-salary" />;
  const data = await loadNow(supabase);
  if (data.kind === "setup") return <NowSetup reason={data.reason} />;
  const { count } = await supabase.from("transactions").select("id", { count: "exact", head: true }).eq("status", "pending");
  const paybacks = data.dueLoans.length > 0 ? await loadLinkable(supabase, "in") : [];
  // A reminder that cannot be worked out must not take the page down.
  const { cards } = await loadCards(supabase, data.today).catch(() => ({ cards: [] }));
  return <NowPage data={data} pending={count ?? 0} paybacks={paybacks} reminders={cardReminders(cards, data.today)} />;
}
