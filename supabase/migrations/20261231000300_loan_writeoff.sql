-- rev-76: writing off a loan. What is still owed becomes spending, so the loan is closed without money coming back.

alter table public.loan_events drop constraint if exists loan_events_kind_check;
alter table public.loan_events add constraint loan_events_kind_check check (kind in ('payment', 'postpone', 'forgive'));

alter table public.loan_events drop constraint if exists loan_events_forgive_amount;
alter table public.loan_events add constraint loan_events_forgive_amount check (kind <> 'forgive' or amount is not null);

-- The money already left when it was lent, so the spending is matched by an equal entry back into the same account (a transfer, so it
-- is not income). txn_id is the spending; this is the matching entry.
alter table public.loan_events add column if not exists offset_txn_id uuid references public.transactions (id) on delete set null;

drop policy if exists "own loan_events: insert" on public.loan_events;
create policy "own loan_events: insert" on public.loan_events for insert to authenticated with check (
  user_id = auth.uid()
  and exists (select 1 from public.loans l where l.id = loan_id and l.user_id = auth.uid())
  and (txn_id is null or exists (select 1 from public.transactions t where t.id = txn_id and t.user_id = auth.uid()))
  and (offset_txn_id is null or exists (select 1 from public.transactions t where t.id = offset_txn_id and t.user_id = auth.uid()))
);

-- Rollback (only while no loan has been written off):
--   alter table public.loan_events drop constraint loan_events_forgive_amount;
--   alter table public.loan_events drop constraint loan_events_kind_check;
--   alter table public.loan_events add constraint loan_events_kind_check check (kind in ('payment', 'postpone'));
--   drop policy "own loan_events: insert" on public.loan_events;
--   alter table public.loan_events drop column offset_txn_id;
--   then create the insert policy again as in 20261230000000_lending.sql.
