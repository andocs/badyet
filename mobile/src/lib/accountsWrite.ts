import type { SupabaseClient } from '@supabase/supabase-js';
import { moveWithinGroup } from '@/lib/accounts/order';
import { anchorAmount, parseAccountEdit, parseNewAccount, type AccountKind } from '@/lib/accounts/v13';
import { parsePesos } from '@/lib/domain/money';

export type Result = { ok: true } | { error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX = 100_000_000_000;

/** Adds an account and its first balance anchor (the opening amount). Same rules as the web action. Never a full card number. */
export async function addAccount(supabase: SupabaseClient, input: Record<string, string>): Promise<Result> {
  const parsed = parseNewAccount(input);
  if (!parsed.ok) return { error: parsed.error };
  const a = parsed.value;
  const { data, error } = await supabase
    .from('accounts')
    .insert({
      name: a.name,
      kind: a.kind,
      institution: a.institution,
      last4: a.last4,
      color: a.color,
      credit_limit: a.creditLimit,
      statement_day: a.statementDay,
      due_day: a.dueDay,
    })
    .select('id')
    .single();
  if (error || !data) return { error: error?.code === '23505' ? 'You already have an account with that name.' : 'Could not save the account. Try again.' };
  const anchor = await supabase.from('balance_anchors').insert({ account_id: data.id, as_of: new Date().toISOString(), amount: anchorAmount(a.kind, a.opening), source: 'wizard' });
  if (anchor.error) return { error: 'The account was added but its starting balance was not saved. Use Reconcile to set it.' };
  return { ok: true };
}

/** Sets the account's real balance now. It becomes the latest anchor; confirmed transactions after it move it from there. */
export async function reconcileAccount(supabase: SupabaseClient, input: { accountId: string; balance: string }): Promise<Result> {
  if (!UUID.test(input.accountId)) return { error: 'Pick an account.' };
  const entered = parsePesos(input.balance);
  if (entered === undefined || entered < 0 || entered > MAX) return { error: 'Enter the balance like 1,250.50.' };
  const acct = await supabase.from('accounts').select('id, kind').eq('id', input.accountId).is('archived_at', null).maybeSingle();
  if (!acct.data) return { error: 'That account was not found.' };
  const { error } = await supabase.from('balance_anchors').insert({
    account_id: input.accountId,
    as_of: new Date().toISOString(),
    amount: anchorAmount(acct.data.kind as AccountKind, entered),
    source: 'reconcile',
  });
  return error ? { error: 'Could not save the balance. Try again.' } : { ok: true };
}

/** Moves money between two of your accounts: two confirmed transfer rows that point at each other. */
export async function moveMoney(supabase: SupabaseClient, input: { from: string; to: string; amount: string; note?: string }): Promise<Result> {
  if (!UUID.test(input.from) || !UUID.test(input.to)) return { error: 'Pick both accounts.' };
  if (input.from === input.to) return { error: 'Pick two different accounts.' };
  const amount = parsePesos(input.amount);
  if (amount === undefined || amount <= 0 || amount > MAX) return { error: 'Enter an amount above zero.' };

  const owned = await supabase.from('accounts').select('id').in('id', [input.from, input.to]).is('archived_at', null);
  if ((owned.data ?? []).length !== 2) return { error: 'One of those accounts was not found.' };

  const now = new Date().toISOString();
  const note = input.note?.trim().slice(0, 200);
  const base = { occurred_at: now, kind: 'transfer', source: 'transfer', status: 'confirmed', confirmed_at: now, ...(note ? { note } : {}) };
  const { data, error } = await supabase
    .from('transactions')
    .insert([
      { ...base, account_id: input.from, amount: -amount },
      { ...base, account_id: input.to, amount },
    ])
    .select('id, account_id');
  if (error || !data || data.length !== 2) return { error: 'Could not move the money. Try again.' };
  const out = data.find((r: { account_id: string }) => r.account_id === input.from) as { id: string } | undefined;
  const inn = data.find((r: { account_id: string }) => r.account_id === input.to) as { id: string } | undefined;
  if (!out || !inn) return { error: 'Could not move the money. Try again.' };
  const a = await supabase.from('transactions').update({ transfer_peer_id: inn.id }).eq('id', out.id);
  const b = await supabase.from('transactions').update({ transfer_peer_id: out.id }).eq('id', inn.id);
  if (a.error || b.error) return { error: 'The money moved but the two sides were not linked. Check Inbox.' };
  return { ok: true };
}

/** Renames an account or changes its bank or wallet name, last four digits and colour. Same rules as the web action. */
export async function editAccount(
  supabase: SupabaseClient,
  input: { id: string; name: string; institution?: string; last4: string; color: string },
): Promise<Result> {
  if (!UUID.test(input.id)) return { error: 'That account was not found.' };
  const parsed = parseAccountEdit({ name: input.name, institution: input.institution ?? '', last4: input.last4, color: input.color });
  if (!parsed.ok) return { error: parsed.error };
  const a = parsed.value;
  const { error } = await supabase.from('accounts').update({ name: a.name, institution: a.institution, last4: a.last4, color: a.color }).eq('id', input.id).is('archived_at', null);
  if (error) return { error: error.code === '23505' ? 'You already have an account with that name.' : 'Could not save the account. Try again.' };
  return { ok: true };
}

/** Archives an account (its transactions are kept). The web accounts actions have no archive rule to copy, so this only checks the id and that the account is still active. */
export async function archiveAccount(supabase: SupabaseClient, id: string): Promise<Result> {
  if (!UUID.test(id)) return { error: 'That account was not found.' };
  const { data, error } = await supabase.from('accounts').update({ archived_at: new Date().toISOString() }).eq('id', id).is('archived_at', null).select('id');
  if (error) return { error: 'Could not archive the account. Try again.' };
  if (!data || data.length === 0) return { error: 'That account was not found.' };
  return { ok: true };
}

/** Moves an account one place earlier or later in the list (same rules as the web action; positions are renumbered from the current order). */
export async function moveAccount(supabase: SupabaseClient, input: { accountId: string; dir: 'earlier' | 'later' }): Promise<Result> {
  if (!UUID.test(input.accountId)) return { error: 'That account was not found.' };
  const { data, error } = await supabase.from('accounts').select('id, kind').is('archived_at', null).order('sort').order('created_at');
  if (error) return { error: 'Could not move the account. Try again.' };
  const rows = (data ?? []) as { id: string; kind: string }[];
  const ids = rows.map((r) => r.id);
  const kinds = new Map(rows.map((r) => [r.id, r.kind]));
  const next = moveWithinGroup(ids, (id) => kinds.get(id) ?? '', input.accountId, input.dir);
  if (!next) return { ok: true };
  for (const [i, id] of next.entries()) {
    const { error: e } = await supabase.from('accounts').update({ sort: i }).eq('id', id);
    if (e) return { error: 'Could not move the account. Try again.' };
  }
  return { ok: true };
}
