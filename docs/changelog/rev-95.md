# rev-95: Payment dropdown, billing picker top right, phone statement month picker and compare reconcile icon, bonus included in the pay-arrived total

_2026-12-10 13:42_

Delivered: Web Record payment is a dropdown (full or partial); billing picker level with its heading; phone statement month picker and compare reconcile icon; "Did the pay arrive?" total includes the cutoff's bonuses and payslip layout.
Files: components/v13/accounts/card-pay.tsx (edit): PayMenu, partial preselect
Files: app/(v13)/accounts/page.tsx, app/(v13)/accounts/[id]/page.tsx (edit): menu and ?pay=full|partial
Files: lib/cards/billing.ts (edit): cardDue
Files: components/v13/accounts/billing.tsx, app/v13.css (edit): picker beside heading, amount inline in menu
Files: lib/pay/arrival.ts, lib/pay/arrival.test.ts (new); lib/now/load.ts (edit): pay total with bonuses, archived bonus rules left out
Files: components/v13/reminders/answer-sheet.tsx, mobile/src/components/Payday.tsx (edit): wording for a total that includes the bonus
Files: mobile/src/components/CardBilling.tsx, BudgetMonthSheet.tsx, AccountDetailSheet.tsx (edit): month picker and icon
Pages: Accounts (web), Card billing (web), phone account sheet, pay arrived (web, phone)
Decisions: compare icon chosen over the rev-91 circle-check.
Deviations: web snapshots are not pixel-exact (small spacing offsets); phone changes not tried on a device or emulator.
Checks: PASS (web test, lint, typecheck, build; mobile typecheck, lint, 206 tests)
Follow-ups: the next-pay preview on Now still leaves bonuses out (rev-97).
