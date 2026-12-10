-- rev-97: "Save for this month only" can change any payslip line, and add a line for one month, so a paid cutoff can be
-- matched to the real payslip. Run once in the Supabase SQL editor.
alter table public.payslip_month_edits drop constraint if exists payslip_month_edits_source_check;
alter table public.payslip_month_edits add constraint payslip_month_edits_source_check
  check (source in ('income_tax', 'sss', 'philhealth', 'pagibig', 'penboost', 'custom', 'base_share', 'allowance', 'savings_plan', 'other_deduction', 'bonus', 'de_minimis', 'one_off', 'extra'));
alter table public.payslip_month_edits add column if not exists kind text check (kind in ('earning', 'deduction'));
alter table public.payslip_month_edits add column if not exists taxable boolean;
-- Rollback: delete the rows with the new sources, restore the old source check, and drop the kind and taxable columns.
