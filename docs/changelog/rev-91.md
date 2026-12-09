# rev-91: Phone follows the web (screen by screen) and the web payslip builder changes

_2026-12-09 20:36_

## What changed
- Phone (Expo): header subtitles removed except the Now date line; hide-amounts eye beside hero amounts; hidden amounts show ₱****; micro-animations (rise on load, bar grow, tick pop) with reduced-motion fallback.
- Now: + expense beside the bell, payday banner, Balance carousel, Reminders as its own screen with the web-style answer sheet.
- History page (More menu), Accounts (Transfer, account sheet with Save/Archive, Reconcile icon), Budget (month picker, future years with year navigation), Salary + payslip builder, Pay checklist, Debts (loans and lending cards), Bonuses, Savings, Forecast (year by year), Inbox (details sheet, filter), Quick add, Rules, Settings sheets.
- Sheets: Save left, red Delete/Remove right; date and month pickers; sliding switches for 2-4 choices; dropdowns instead of chips.
- Web: payslip builder hero, Revert + Save menu, tappable line rows with a modal, savings plan Edit, other deductions list with a side panel, Add button spacing.
## Checks
- mobile: tsc, expo lint, 206 vitest tests, android export bundle OK. web: tsc, eslint (salary), 864 vitest tests.
- Emulator (cover screen, made-up data): all main screens and the main sheets captured and viewed.
## Known gaps
- Setup wizard not on the phone; rule editor keeps collapsible steps and chips for multi-select "From"; archive has no web rule to mirror; Budget hero wraps on the cover width; Budget view switch sits under the title on the cover screen.
