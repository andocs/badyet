import { NowPage, NowSetup } from "@/components/v13/now";
import { loadNow } from "@/lib/now/load";
import { loadCards } from "@/lib/cards/load";
import { cardReminders } from "@/lib/cards/reminders";
import { money } from "@/lib/domain/money";
import { loadLinkable } from "@/lib/lending/load";
import { loadOfficeToSettle } from "@/lib/now/office";
import { reminderItems, type OfficeToSettle } from "@/lib/now/reminder-items";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Now · Bad(yet)" };

export default async function Now() {
  const supabase = await createClient();
  if (!supabase) return <NowSetup reason="no-salary" />;
  const data = await loadNow(supabase);
  if (data.kind === "setup") return <NowSetup reason={data.reason} />;
  const noOffice: OfficeToSettle = { days: [], excess: money(0) };
  // A reminder that cannot be worked out must not take the page down.
  const [paybacks, { cards }, office] = await Promise.all([
    data.dueLoans.length > 0 ? loadLinkable(supabase, "in") : [],
    loadCards(supabase, data.today).catch(() => ({ cards: [] })),
    data.settleOpen > 0 ? loadOfficeToSettle(supabase).catch(() => noOffice) : noOffice,
  ]);
  const reminders = reminderItems({ today: data.today, periodStart: data.view.period.start, payday: data.payday, loans: data.dueLoans, office, cards, cardReminders: cardReminders(cards, data.today) });
  return <NowPage data={data} paybacks={paybacks} reminders={reminders} />;
}
