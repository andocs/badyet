# How UI changes are made

1. **Screenshot as you build.** Every screen, sheet, pop-up and state that is built or changed is screenshotted into `docs/ui/inventory/` (with an `INDEX.md`) in the same slice. Look there first when a change is requested.
   **Made-up data only**, from a local or demo instance. Never production, never a real account.
   Web: `node scripts/ui-inventory.mjs`. Android app: `node scripts/mobile-inventory.mjs` (emulator; setup notes at the top of the file), pictures in `inventory/android/`.
2. **Mockups before code**, approved by the owner.
3. **Show before and after.**
4. **Keep the app's identity** (DESIGN.md), but not plain: gradient figure band, icon header, account cards, grouped sections, a preview of what saving will do.
5. **Show the full extent:** every option, toggle, help line and conditional state.
6. Calendars keep their weekday letters (S M T W T F S).
7. **Inputs:** underlined text inputs and steppers are preferred. Most controls get a microanimation, with a reduced-motion fallback.
8. **Every action that reaches the server needs feedback:** see `docs/ui/actions.md`.

## Standard controls (chosen 2026-12-08, working examples in `docs/mockups/final/`)

| Job | Control |
|---|---|
| Text and amounts | Notched outline, label and value in the pressed-well lettering (11px bold capitals; Gabarito value). Amounts check as you type and shake with a reason |
| Dropdown | A header over a pill that grows into the list. No underline dropdown |
| Months and days | Wheel; calendars keep weekday letters |
| 2 to 4 choices | Sliding switch |
| Choosing an account | Card stack; a hovered card lifts and tilts left |
| Transaction type | Sliding switch at the top: Spend, Transfer, Refund, Payback |
| Counts and percentages | Stepper |
| Only where they fit | Icon field, names as tags, suggestions, big amount with quick additions |

Mockups committed to this public repo use made-up names and amounts only.
