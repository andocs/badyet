# rev-98: Payslip builder: Add line and Save payslip per cutoff, month navigation, clearer bonus lines, taxable recurring earnings

_2026-12-10 18:29_

Delivered: each payslip has + Add line (sheet) and Save payslip (dropdown only when planned), web and phone; web month arrows; phone month arrows and monthly total hero; Revert/Standard layout, the This month only tickbox and phone month settings removed; bonus lines read non-taxable, (de minimis), taxable or under the cap; recurring added earnings can be taxed; a one-month bonus change uses the cap first; phone take-home no longer spills off the card.
Files: supabase/migrations/20261231000900_payslip_taxable_lines.sql (new)
Files: lib/pay/builder-save.ts, lib/pay/builder-save.test.ts (new): what one payslip saves, shared by web and phone
Files: lib/engine/{payslip,bonus,rows,types,year-tax.test}.ts, lib/pay/month-edits.ts, lib/salary/{load,event-input}.ts (edit)
Files: components/v13/salary/payslip-builder.tsx, app/(v13)/pay/actions.ts (edit)
Files: mobile/src/components/{PayslipBuilder,PayslipSheets}.tsx, PayslipLineSheet.tsx (new), mobile/src/lib/{payslipSave,salaryEvents}.ts, scripts/mobile-inventory.mjs (edit)
Pages: Payslip builder (web, phone)
Decisions: phone changes wait for Save payslip; paid payslips cannot have layout lines moved or removed; basic pay and tax split between cutoffs can no longer be changed in the UI.
Deviations: none
Checks: PASS (web test, lint, typecheck, build; mobile typecheck, lint, 206 tests); web save flow walked on the demo app; phone screens checked in the emulator.
Follow-ups: owner applies 20261231000900.
