import { LoansManager } from "@/components/v13/installments/manager";
import { loadLoanAccounts } from "@/lib/installments/accounts";
import { loadInstallments } from "@/lib/installments/save";
import { todayManila } from "@/lib/plans/validate";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Loans · Bad(yet)" };

export default async function Loans() {
  const supabase = await createClient();
  if (!supabase) return <p className="v-main">Supabase is not configured.</p>;
  const [{ plans, missing }, accounts] = await Promise.all([loadInstallments(supabase), loadLoanAccounts(supabase)]);
  return (
    <main className="v-main">
      <div className="v-stack v-l">
        <div>
          <h1>Loans</h1>
          <div className="v-lbl">Card plans and loans. Each one sits in your budget as its own line until the last payment.</div>
        </div>
        <LoansManager plans={plans} accounts={accounts} today={todayManila()} missing={missing} />
      </div>
    </main>
  );
}
