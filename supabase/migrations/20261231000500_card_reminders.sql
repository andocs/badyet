-- Per-card reminder switches. Adds columns only; nothing existing changes.
-- Rollback: alter table accounts drop column remind_due, drop column warn_on;
alter table accounts
  add column if not exists remind_due boolean not null default true,
  add column if not exists warn_on boolean not null default true;
