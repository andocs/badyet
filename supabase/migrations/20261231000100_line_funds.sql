-- rev-66: a savings budget line can belong to a savings fund. The line's amount goes straight into that fund, so a budget without the
-- line gives the fund nothing.

alter table public.budget_lines_v2 add column if not exists fund_id uuid references public.funds (id) on delete set null;
create index if not exists budget_lines_v2_fund on public.budget_lines_v2 (fund_id) where fund_id is not null;

-- true = a fund fed by budget lines also takes shared savings by its fill rule. Off unless you turn it on.
alter table public.funds add column if not exists top_up boolean not null default false;

-- Rollback:
--   alter table public.budget_lines_v2 drop column fund_id;
--   alter table public.funds drop column top_up;
