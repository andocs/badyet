# rev-95 request (owner notes, 2026-12-10). Planning only: no code until mockups are approved.

## Notes (questions)
- Why does the total on "Did the pay arrive?" not include the bonus?
- Maybe save the year's taxed income and recalculate for tax adjustments, i.e. save actual payslips instead of only forecasting/building.
- In the pay arrival reminder, add a button to edit the payslip for that cutoff, especially when the total differs from what came in.

## Accounts
- Web account panel: turn "Record payment" into a green dropdown button (record full / record partial).
- Web "Billing periods" card: move the billing period picker to the upper right, level with the header.
- Mobile: pay-arrived sheet still uses the old design; match the web.
- Mobile: reconcile icon not yet changed.
- Mobile: convert the statement pills to month pickers.
- Mobile "add destination": round peso/percent pill on the right, one general amount input on the left.
- Mobile: the receive button should say "Mark as received" and span the full card width.

## Bonuses
- Add inputs for taxable and non-taxable bonus; show the de minimis input only when the bonus is taxable.
- "How it is worked out" cards (Months of base pay / Eligible x component x multiplier / A fixed amount): still relevant? Maybe remove, since the sheet already has a Kind input that seems to use the same logic.

## Scout findings so far (UI)
- Web panel Record payment is a link to /accounts/[id]?pay=1: app/(v13)/accounts/page.tsx:200-205; full/partial toggle: components/v13/accounts/card-pay.tsx:11-18.
- Billing card: components/v13/accounts/billing.tsx:32-50 (uses Pick, not a month picker).
- Split-button precedent: components/v13/salary/payslip-builder.tsx:221-232.
- Mobile reconcile icon sync-outline: mobile/src/components/AccountDetailSheet.tsx:46-48. Web Reconcile buttons seen are text only, so which new icon is meant needs confirming.
- Mobile billing period Dropdown: mobile/src/components/CardBilling.tsx:94; MonthInput: mobile/src/components/DateInput.tsx:96.
- Mobile DestSheet: mobile/src/components/BonusEditSheets.tsx:120-176; web pill: components/v13/bonuses/card.tsx:106-129.
- Mobile "Received" button: mobile/src/app/(tabs)/plan/bonuses.tsx:151-154.
