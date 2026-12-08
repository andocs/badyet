# Actions that reach the server, and what you should see

Inventory taken 2026-12-08 from the code. "Unchecked" means it was not verified.

## Standard (proposed, not built yet)

| Situation | While it runs | Done | Failed |
|---|---|---|---|
| **A. Save in a sheet** | Pressed button shows a spinner and "Saving…"; the rest of the sheet is locked | Sheet closes, toast | Message inside the sheet, what you typed is kept, "Try again" |
| **B. Quick action on a row** (confirm, tick, mark sent) | Row dims with a spinner | Row updates, toast with Undo | Row returns, toast says why |
| **C. Delete, remove, archive, undo** | Confirm modal first, then A | Toast | Message in the modal |
| **D. Many writes at once** (settle, many months, bonus split, upload, setup) | Progress modal that cannot be dismissed | Result summary | What was and was not saved |
| **E. Opening a screen** | Skeleton shaped like that screen | Content | Message with "Try again" |

Existing pieces to reuse on web: `useConfirm` and `useToast` (`components/v13/feedback.tsx`), `nav-progress.tsx`, `v-skel`. The phone has no toast and uses system alerts: it needs a toast, a confirm modal and a skeleton component.

## Web actions

| Area | Actions | Today | Gap | Type |
|---|---|---|---|---|
| Quick add, bills | add expense, mark sent, undo, pay arrived, Now categories | "Saving…" / buttons disabled | no toast | A, B |
| Inbox | confirm, ignore (Not mine), refund, split pair, not a refund | nothing on confirm or ignore | **no pending, no toast** | B |
| Inbox edit, held captures | edit item, resolve capture | "Saving…" / "Confirming…" | no toast | A |
| Accounts | add, edit, reconcile, move money, QR upload/remove, order | "Saving…", "Saving order…" | no toast; upload has no progress | A, D |
| Budget | line, category, pool, plan, settle office day, take from pool | "Saving…", toast, confirm on delete | settle and pool moves need D | A, C, D |
| Funds, forecast | save, archive, reorder, month override, bulk | "Saving…", toast | **archive does not confirm** | A, C, D |
| Bonuses | rule, received, remove, destinations | "Saving…", confirm on remove | | A, C |
| Loans (installments) | save, delete | "Saving…", confirm | | A, C |
| Lending | lend, split, payback, postpone, write off, delete | "Saving…" / "Removing…" | delete uses an inline "Yes, remove it", not the modal | A, C |
| Salary and tax | savings plan, deductions, events, allowances, templates | unchecked | check pending and confirm | A, C, D |
| Pay checklist | tick, untick, send rest, undo, accounts | buttons disabled | **no success feedback** | B |
| Rules, settings | rule save, toggle, move, remove, paydays, patterns | "Saving…", toast, confirm on remove | pending only on add for settings | A, B, C |
| Setup, sign in, sign out | finish setup, sign in, sign out | unchecked | | D |

## Phone actions

| Area | Today | Gap | Type |
|---|---|---|---|
| Add expense | "Saving…" button | no confirmation beyond leaving | A |
| Inbox confirm / ignore | nothing | **no pending, no toast** | B |
| Accounts sheets | busy button, sheet closes | no toast | A |
| Budget, funds, bonuses, salary | busy button, system alert to confirm | multi-step saves have no progress | A, C, D |
| Pay checklist | busy flag | no success feedback | B |
| Loans (installments) | busy button | **delete does not confirm** | C |
| Lending, rules | busy button, system alert | | A, C |
| Sign in | spinner | | D |

## Screen loading

| Where | Today | Wanted |
|---|---|---|
| Web: Accounts, Bonuses | their own skeleton | keep |
| Web: every other page | one generic skeleton | one per page shape |
| Phone: Accounts | tile skeleton | keep |
| Phone: other screens | the text "Loading…" | skeletons |
