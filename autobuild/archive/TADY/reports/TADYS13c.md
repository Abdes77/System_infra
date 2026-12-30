STATUS: DONE

Verify: exit 0 in 2094 s

The staff app has "Money": `/money` (fees per plan, find a workspace, compare with platform invoices) and `/money/<tenant id>` (budget and fee, totals, unfinished charges, waiting and failed refunds, ledger with "Load more", Correct, Pay back what is left, Try again, own fee and back to the plan's).

## Done when

- **`page.test.tsx`** (`money page`, `money page: permissions`): in the run below. "not set" and 0 are told apart, an edit asks first and sends `{ planKey: 'standard', feeBp: 725 }`, the comparison sends the lines and shows the difference, loading, empty and error; without `advertising.read` no request and the notice, without `advertising.money` no action.
- **`tenant.test.tsx`** (`money of a workspace`, `money of a workspace: actions`): every kind with its label (`shared` "Lead finding", a marker "Note"), load more, waiting and failed refunds, closed and feature off, nothing sent before the confirmation, one call per confirmation with a double click, both refusals in words, nothing sent again after a network or internal error (also while offline), exact amounts for JPY, EUR and KWD.
- **`shell.test.tsx`**: the row `['advertising.read', '/money']` added, other rows unchanged; 12 passed.
- **`pnpm test apps/admin packages/i18n`**: 13 files, 144 tests passed.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **`pnpm test:a11y`**: exit 0.
- **Full verify** on a rebuilt test database: exit 0; 1,970 files passed, 29 skipped; 80,607 tests passed, 54 skipped, 0 failed. No source file changed after it.
- **`node autobuild/steps/verify-proof.mjs check TADYS13c apps/admin/src/routes/money/page.test.tsx`**: run right after this report was written.

a11y: 30 cases passed, 0 failed; the new case `advertising money` scans `/money`, a workspace's money and the open Correct dialog in en and ar-XB with no serious or critical finding, and checks that neither page scrolls sideways at 375 px.

## Files of the page

- apps/admin/src/routes/money/: page.tsx, tenant.tsx, compare.tsx, fees.tsx, actions.tsx, queries.ts, page.test.tsx, tenant.test.tsx
- apps/admin/src/views/tenants/overview.tsx (deletion dialog texts) and overview.test.tsx (new; the dialog had no component test)
- apps/admin/src/router.tsx, views/shell.tsx, views/shell.test.tsx
- packages/i18n/locales/en.json (`admin.money`, `admin.moneyPage`, three `admin.delete` texts), ar-XB.json
- e2e/a11y/admin.spec.ts

For TUI01: the scroll container of `Table` in `@erp/ui` cannot take the keyboard focus, so a wide table without a link or button in it (the ledger at phone width) cannot be scrolled by keyboard. The entry "Money" is in the sidebar beside Service credits; it has no icon of its own, like the other entries.

## For the reviewer

- "A `support` user" holds `advertising.read` only: no button on either page, and no request beyond `me`, `fees.list`, `funds.get`, `funds.list` and, with `tenants.read`, `tenants.get` and `tenants.list` (`compare` is a read and is offered).
- Each `funds.get` and `funds.list` leaves an access row in the tenant's log, so a reread after an action leaves two more.
- The choices are the `- TADYS13c:` lines at the end of `docs/DECISIONS.md`.

Deviations:
- A correction treats every answer that is not a refusal as a lost answer, not only a network error.
- The label of `receivedMinor` is "Came in (spent and left)": the number includes corrections.
- The list of chargeable currencies is copied into `queries.ts`, with a test that holds it equal to the server's (that test imports the server file by a relative path).
- "Back to the plan's fee" and "Try again" stay visible and switched off when there is nothing to do, so that the focus is never lost.

Skipped: no live check. Nothing here calls an outside service.

Rule 14: no search; the step is a screen of this product. Used what is there: the parts of `@erp/ui`, `formatMinor` and `when` of the credits pages, `majorToMinor` of `@erp/blocks`, the `Toast` of the operations page, `StatusBadge` of the tenants list. No new dependency, no copied file.
