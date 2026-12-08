-- rev-79: per-card usage warning and spend target. Adds columns only; nothing existing changes.
-- Rollback: alter table accounts drop column warn_pct, drop column spend_target, drop column spend_target_since;
alter table accounts
  add column if not exists warn_pct smallint check (warn_pct between 1 and 100),
  add column if not exists spend_target bigint check (spend_target > 0),
  add column if not exists spend_target_since date;
