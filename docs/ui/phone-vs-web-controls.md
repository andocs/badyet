# Phone sheets, loaders and inputs against the web standard

Taken 2026-12-10 from the Android app on a Galaxy Z Fold 3 cover-size emulator (made-up data, `docs/ui/inventory/android/cover/sheet-*.png`), the phone code (`mobile/src/components`), and the web standard in `docs/ui/README.md` and `docs/ui/actions.md`.
**Matches** = same idea and look. **Differs** = a visible difference. **Gap** = the web has it, the phone does not.

## Sheets (pop-ups)

| Piece | Web | Phone | |
|---|---|---|---|
| Container | Dialog: bottom sheet on a phone, side panel on desktop | Bottom sheet with scrim and grab bar (`Sheet.tsx`, 18 screens use it) | Matches |
| Header | Round icon, title, one-line subtitle, close button | Title only; closes by scrim, back or Cancel | Differs |
| Figure band | Gradient band for the one figure the sheet is about | Only quick add and edit item (`AmountBand`) | Differs |
| Actions | One full-width main button; close is the X | Cancel and Save side by side | Differs |
| Saving | Spinner and "Saving…", the rest locked | "Saving…" and 60% opacity, no spinner, rest not locked | Gap |
| Failure | Message in the sheet, typed values kept | Message above the buttons, values kept | Matches |
| Delete or archive | Confirm modal (what goes, what stays), then the save flow | 20 uses of the system alert (`Alert.alert`), plain text | Differs |
| Preview of what saving does | Shown in most sheets | Only the loan sheet ("Paid / Left / Interest") | Gap |

## Inputs

| Control | Web standard | Phone | |
|---|---|---|---|
| Text | Notched outline, label on the border, bold capitals | Same (`Field` + `Input`, label notch, green on focus) | Matches |
| Amount | Checked as you type: tick, or shake and a reason | Plain input, checked when you press Save | Gap |
| Amounts when hidden | Typed figures show as dots | Not hidden in inputs | Gap |
| Dropdown | Header over a pill that grows into the list | None: choices are rows of round chips, which wrap over several lines | Differs |
| Two to four choices | Sliding switch | Sliding switch (`SlideSwitch`); type switch now icons only | Matches |
| Months and days | Wheel | Month grid and calendar grid opened under the field (weekday letters kept) | Differs |
| Counts and percentages | Stepper | Stepper (`Stepper.tsx`, 5 uses) | Matches |
| Choosing an account | Card stack | Card stack (`CardStack.tsx`) | Matches |
| On / off | Sliding switch | The system switch (`Switch`, 5 screens) | Differs |
| Colour | Round swatches, ticked when chosen | Round swatches | Matches |

## Loaders and feedback

| Piece | Web | Phone | |
|---|---|---|---|
| Opening a screen | Skeleton shaped like that screen | Skeleton, but 12 screens use one generic shape (figure band over two cards), so History, Forecast and Loans do not look like themselves while loading | Differs |
| Pulsing | Shimmer | Pulse, respects reduced motion | Matches |
| Button while saving | Spinner | Text only (5 spinners in the whole app) | Gap |
| Many writes at once | Progress modal that cannot be dismissed | None found | Gap |
| Toast | Bottom toast, Undo on quick actions | Bottom toast (no Undo) | Matches |
| Refresh | Auto-refresh | Pull to refresh | Matches |

## What this means

Biggest visible gaps, in order of how often you will notice them:
1. **Delete and archive use the system alert**, not a themed confirm. Replace with one confirm sheet used everywhere (20 places).
2. **Choice lists as wrapping chips** fill the screen on a narrow phone (category, account, fill rule). A dropdown like the web's would shorten every form.
3. **Amount fields do not check as you type**, and do not mask when amounts are hidden.
4. **Saving feedback is thin**: no spinner, and the sheet stays tappable while it saves.
5. **Loading shapes** do not match their screens.

Sheet headers (icon, subtitle, close button) and the on/off switch are smaller polish items.

## Status after rev-90 (built on branch rev/90-phone-fold, 2026-12-10)

Closed, and checked on the Fold-sized emulator unless marked:
- **Delete and archive** now use one themed confirm sheet (`useConfirm`, shows what goes and what stays). Checked on top of another pop-up.
- **Choice lists over 6 options** are a dropdown pill that opens upward (`Dropdown`), with the website's fade-in rows and turning chevron. Short lists stay chips.
- **Amount fields** check as you type (tick, red border, shake, "Numbers only") and show dots when amounts are hidden. The tick is checked; the shake and dots are in the code, not photographed.
- **Sheet header** has an icon, a one-line subtitle and a close button; **one full-width main button** with a spinner and "Saving…", "Try again" on failure. The sheets that have their own footer (loan detail and form) and the budget line sheet (its own header) were left as they were.
- **Loading shapes** now match History, Savings, Debts and Now.
- **On/off switches** use the website's sliding switch (`AppSwitch`).
- **Toasts** can carry an action (Undo or Retry); the API is built, only a few places use it yet.
- **Press animation** (shrinks to 96% like the website's buttons) on chips, buttons, pager and dropdown; reduced motion turns it off.

Still different: the forecast's Budget chips on the hero, multi-select chips, the grouped "Take it from" picker, and the date wheel (the calendar grid stays, by choice).
