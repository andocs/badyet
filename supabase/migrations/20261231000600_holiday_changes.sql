-- rev-93: your own changes to the built-in holiday list: days you add, and built-in days you count as working days.
-- Paydays move earlier and card due dates later around these days. Adds one table; nothing existing changes.
create table if not exists public.holiday_changes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  on_date date not null,
  kind text not null check (kind in ('add', 'remove')),
  name text check (char_length(name) <= 60),
  primary key (user_id, on_date)
);

alter table public.holiday_changes enable row level security;

drop policy if exists "own holiday_changes" on public.holiday_changes;
create policy "own holiday_changes" on public.holiday_changes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Rollback: drop table public.holiday_changes;
