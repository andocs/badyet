# rev-99: Raise wizard accepts past months when it has happened

_2026-12-10 18:58_

Delivered: "It has happened" allows the effective month up to three years back; "I'm expecting it" stays future-only.
Files: components/v13/salary/raise-wizard.tsx, mobile/src/components/RaiseWizard.tsx (edit)
Pages: Raise wizard (web, phone)
Decisions: bug fix, no mockups (no layout change).
Deviations: phone not tried on a device or emulator.
Checks: PASS (web test, lint, typecheck, build; mobile typecheck, lint, 206 tests); web picker tried on the demo app.
Follow-ups: none
