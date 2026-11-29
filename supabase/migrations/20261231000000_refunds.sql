-- rev-63: refunds. A refund is money coming in that is filed as negative spending (kind 'expense', amount above zero) in the
-- purchase's category, so every spending total takes it off by itself.

alter table public.transactions
  -- The purchase it gives money back for, when known.
  add column if not exists refund_of uuid references public.transactions (id) on delete set null,
  -- true = the app matched and filed it by itself.
  add column if not exists refund_auto boolean not null default false,
  -- true = you said "not a refund", so it is never filed by itself again.
  add column if not exists refund_skip boolean not null default false;

create index if not exists transactions_refund_of on public.transactions (refund_of) where refund_of is not null;

-- A capture rule can now say a message is a refund.
alter table public.capture_rules drop constraint if exists capture_rules_kind_check;
alter table public.capture_rules add constraint capture_rules_kind_check check (kind in ('spending', 'income', 'refund', 'transfer', 'payment'));

-- Rollback:
--   alter table public.transactions drop column refund_of, drop column refund_auto, drop column refund_skip;
--   update public.capture_rules set kind = 'income' where kind = 'refund';
--   alter table public.capture_rules drop constraint capture_rules_kind_check;
--   alter table public.capture_rules add constraint capture_rules_kind_check check (kind in ('spending', 'income', 'transfer', 'payment'));
