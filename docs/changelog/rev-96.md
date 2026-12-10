# rev-96: Bonuses can be taxable or non-taxable; the calculation follows the kind; phone destination input and Mark as received button

_2026-12-10 14:05_

Delivered: Taxable/Non-taxable switch (web, phone); non-taxable bonus is tax-free and outside the 90k cap on cards, payslip and totals; 13th and CIP follow their kind; phone one-offs have no Kind row; one amount with a peso/percent switch; full-width Mark as received.
Files: supabase/migrations/20261231000700_bonus_taxable.sql (new): bonus_rules.taxable, default true
Files: lib/bonuses/save.ts (new): shared write, works before the migration for taxable bonuses
Files: lib/engine/{bonus,payslip,rows,types}.ts, lib/bonuses/{input,view}.ts, lib/salary/load.ts (edit)
Files: components/v13/bonuses/{rules,card}.tsx, app/(v13)/bonuses/actions.ts (edit)
Files: mobile/src/components/{BonusSheets,BonusEditSheets}.tsx, mobile/src/app/(tabs)/plan/bonuses.tsx, mobile/src/lib/bonusRules.ts (edit)
Files: lib/engine/bonus-taxfree.test.ts (new)
Pages: Bonuses (web, phone), Bonus sheet (web, phone), Add destination (phone)
Decisions: no Taxable switch on the 13th month; existing bonuses start as Taxable; a non-taxable bonus shows on the payslip as a tax-free line.
Deviations: phone changes not tried on a device or emulator.
Checks: PASS (web test, lint, typecheck, build; mobile typecheck, lint, 206 tests)
Follow-ups: owner applies the migration.
