# How UI changes are made

1. **Look first.** Read the screenshot inventory in `.private/ui-inventory/` (`INDEX.md` lists it). It holds real data, is ignored by git and must never be committed. Refresh it with `node scripts/ui-inventory.mjs` (you sign in; every write is blocked). The browser cannot show the phone app: put device screenshots in `.private/ui-inventory/phone/`.
2. **Mockups before code**, approved by the owner.
3. **Show before and after.**
4. **Keep the app's identity** (DESIGN.md), but not plain: gradient figure band, icon header, account cards, grouped sections, a preview of what saving will do.
5. **Show the full extent:** every option, toggle, help line and conditional state.
6. Calendars keep their weekday letters (S M T W T F S).
7. **Inputs:** underlined text inputs and steppers are preferred. Most controls get a microanimation, with a reduced-motion fallback.
8. **Every action that reaches the server needs feedback:** see `docs/ui/actions.md`.

Mockups committed to this public repo use made-up names and amounts only.
