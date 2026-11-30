-- rev-69: you can split a transfer back into two separate transactions. A split one is never matched up again by itself.

alter table public.transactions add column if not exists pair_skip boolean not null default false;

-- Rollback:
--   alter table public.transactions drop column pair_skip;
