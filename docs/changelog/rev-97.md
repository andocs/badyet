# rev-97: Edit payslip from the pay reminder, actual or planned payslips, any line changeable for one month, year tax card with December true-up

_2026-12-10 14:50_

Delivered: reminder has Yes / Edit payslip / Not yet (web, phone); builder opens on that month and returns to pick the account; payslips are Actual from the adjusted pay date; every line can change for one month and lines can be added for one month; year tax card; difference applied to December's 2nd cutoff (builder, arrival total, next payday, forecast); next payday includes bonuses.
Files: supabase/migrations/20261231000800_month_edits_all_lines.sql (new)
Files: lib/engine/{payslip,projection,types}.ts, lib/pay/{month-edits,arrival,status}.ts, lib/funds/forecast.ts, lib/now/{load,reminder-items}.ts, lib/salary/load.ts (edit/new)
Files: components/v13/salary/{payslip-builder,year-card}.tsx, components/v13/reminders/{answer-sheet,icons}.tsx, components/v13/accounts/reminders-bell.tsx, app/(v13)/pay/page.tsx (edit/new)
Files: mobile/src/components/{Payday,PayslipBuilder,PayslipSheets,YearTaxCard}.tsx, mobile/src/app/reminders.tsx, mobile/src/app/(tabs)/plan/salary.tsx (edit/new)
Files: lib/engine/year-tax.test.ts (new)
Pages: Pay arrived (web, phone), Payslip builder (web, phone)
Decisions: no separate saved-payslip table; actual = past its pay date, corrected through one-month changes. Year grid shows Actual and Planned. Cutoffs before the starting salary use that salary.
Deviations: other deductions' and savings plan changes are per month only through the same one-month path; budget screens without bonuses do not include the December true-up; phone not tried on a device.
Checks: PASS (web test, lint, typecheck, build; mobile typecheck, lint, 206 tests); edit-payslip flow walked on the demo app.
Follow-ups: owner applies both migrations.
