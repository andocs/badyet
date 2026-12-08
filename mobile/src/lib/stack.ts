import { stableColor } from '@/lib/accounts/order';
import { ACCOUNT_COLORS } from '@/lib/accounts/v13';
import { loadLoanAccounts } from '@/lib/installments/accounts';
import type { StackAccount } from '~/components/CardStack';
import { useHide } from './hide';
import { peso } from './money';
import { supabase } from './supabase';
import { useLoad } from './useLoad';

/**
 * The cards for `CardStack`, in the order given. Kind, colour and balance are loaded; until then (or with no signal) a card shows
 * its name only, so choosing an account never waits.
 */
export function useStackAccounts(accounts: { id: string; name: string }[]): StackAccount[] {
  const { hide } = useHide();
  const { data } = useLoad(() => loadLoanAccounts(supabase));
  return accounts.map((a) => {
    const full = data?.find((x) => x.id === a.id);
    return {
      id: a.id,
      name: a.name,
      kind: full?.kind ?? '',
      color: full?.color ?? stableColor(a.id, ACCOUNT_COLORS.slice(0, 6)),
      balanceText: full ? `${peso(full.balance, hide)}${full.owed ? ' owed' : ''}` : '',
    };
  });
}
