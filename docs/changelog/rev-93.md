# rev-93: paydays and card due dates around weekends and holidays

- A payday on a weekend or PH holiday moves earlier to the closest working day; the cutoffs follow it (first starts the day after the first pay, second on the second pay).
- A credit card due date on a weekend or holiday moves later to the next working day.
- "Has the pay arrived?" starts on payday and asks for 7 days until recorded; phone Reminders and the bell include it.
- Built-in holiday list 2026 and 2027 (Proclamations 1006 and 1427), `lib/domain/holidays.ts`. Eid dates are not included. Editable list in Settings still to do.
- Checks: web 869 tests, phone 206 tests, typecheck and lint; phone Now and Reminders captured on the emulator.
- Holiday editor (approved mockup docs/mockups/holidays): web Settings card, phone Settings row and sheets; table holiday_changes (migration 20261231000600, to be applied by the owner).
