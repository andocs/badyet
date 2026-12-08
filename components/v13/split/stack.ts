import { formatPesos } from "@/lib/domain/money";
import type { LoanAccount } from "@/lib/installments/accounts";
import type { StackAccount } from "../kit/card-stack";

/** Accounts as cards for the card stack. Used by the server (pages and actions). */
export const stackCards = (accounts: readonly LoanAccount[]): StackAccount[] =>
  accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, color: a.color, balanceText: `${formatPesos(a.balance)}${a.owed ? " owed" : ""}` }));
