-- rev-96: a bonus can be marked non-taxable (tax-free in full, outside the yearly cap). Existing bonuses stay taxable.
-- Run once in the Supabase SQL editor. To undo: alter table public.bonus_rules drop column if exists taxable;
alter table public.bonus_rules add column if not exists taxable boolean not null default true;
