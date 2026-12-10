-- rev-98: a recurring line you add can be a taxable earning, and a non-taxable bonus line has its own source so a one-month
-- amount can be saved on it. Run once in the Supabase SQL editor (after 20261231000800).
alter table public.payslip_lines add column if not exists taxable boolean not null default false;
alter table public.payslip_month_edits drop constraint if exists payslip_month_edits_source_check;
alter table public.payslip_month_edits add constraint payslip_month_edits_source_check
  check (source in ('income_tax', 'sss', 'philhealth', 'pagibig', 'penboost', 'custom', 'base_share', 'allowance', 'savings_plan', 'other_deduction', 'bonus', 'bonus_free', 'de_minimis', 'one_off', 'extra'));
-- Rollback: alter table public.payslip_lines drop column if exists taxable; restore the source check from 20261231000800.
