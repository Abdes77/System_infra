STATUS: DONE

Verify: exit 0 in 1995 s

A tenant with advertising money cannot be deleted before that money is settled. `deleteTenant` calls `settleFundsForDeletion` (`packages/server/src/advertising/funds/deletion.ts`) before it cancels or removes anything, and `tenants.delete` answers `CONFLICT` with `advertising_not_settled` or `advertising_refund_open`. `funds.adjust` takes an optional `currency` for a tenant that has none yet.

## Done when

- **First correction, and the deletion's own tests**: `node autobuild/steps/verify-proof.mjs tests TADYS13b '<the seven describes>' <the paths of the plan>`: 22 files, 255 tests passed. That covers `deletion.test.ts` (20), `staff.test.ts` with `funds staff: first correction`, the staff app's `funds.test.ts` with one new case, `delete-advertising.test.ts` (4), and all of `export-delete` and `restore`.
- **`export-delete` and `restore` unchanged**: `git diff --stat` on both folders is empty; `delete-advertising.test.ts` is new. They pass only because a shared row factory changed (first item under Deviations).
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **Full verify**, once, on a rebuilt `erp_test`: exit 0; 1,967 files passed, 29 skipped; 80,563 tests passed, 54 skipped. No source file changed after it.
- **`node autobuild/steps/verify-proof.mjs check TADYS13b packages/server-admin/test/export-delete/delete-advertising.test.ts`**: `ok`, exit 0.

**Faults planted by me**: 16, each run against `deletion.test.ts`, `staff.test.ts` and `delete-advertising.test.ts`, each taken out again. 14 were caught at once.
- "A tenant never stopped is not stopped" survived. I added the case `money of staff only, never a budget, lead finding open`, which catches it.
- "The rows of any tenant count as this tenant's" (no `tenant_id` in the first half of `hasMoney`) still survives. I take the reason to be the row protection of the table, which hides other tenants' rows; I did not test that separately.
- "Charges are not read at Stripe" was caught only by an artificial case, so I added `a refund that had arrived came back and nobody was told`.

## For the reviewer and the next steps

- **T11F** (moves the deletion to `lifecycle/delete.ts`): the call goes with `deleteTenant`, after the check of the id and before `cancelTenantSubscriptions`; the `CONFLICT` answer goes into the `catch` of `tenants.delete`. The head comment of `delete.ts` still says that cancelling comes first: the permission covers only the import, the call and the answer.
- **The delete dialog of the staff app** (`apps/admin/src/views/tenants/overview.tsx`) shows its general "failed" text for both new reasons, as it does for `stripe_cancel_failed`. It is outside this step; TADYS13c is the nearest place. `docs/RUNBOOK.md` says what staff do meanwhile.
- **Cases that could hold a deletion for long**, found by reading, not tested:
  - A refund that Stripe keeps `waiting` holds it for as long as Stripe does.
  - If the tenant's Stripe customer was changed or is shared by two organizations, `syncInvoice` cannot book for it, so an open refund stays open until the customer id is put right.
  - A paid invoice that is gone at Stripe makes the refund throw (an internal error) until staff take the money out with `funds.adjust`.
- **An open dispute does not hold a deletion.** Its money has left already. If it is won after the deletion, the money comes back to us and there is no tenant to give it to. The spec does not say what should happen.

Deviations:
- `packages/db/test/tenant-rows.ts` (outside "Owns"): the factories now give a settled tenant (`stopped_at` 2020, the refund `done`). `export-delete.test.ts` puts a row in every table and expects one call to delete the tenant; its rows were a paid, never stopped tenant with a refund being sent, which this step must refuse. `packages/db/test/ads-funds-tables.test.ts` takes those two members off again in its case about column defaults, so it still proves the same defaults.
- `settleFundsForDeletion` first asks whether the platform knows the tenant and passes when it does not, so that a deletion can be run again. `object-order.test.ts` depends on this: it replaces the tenant database by a fake that refuses unknown queries, and its tenant does not exist.
- Contract section 13 says "not stopped: stop it and refuse". A tenant that never paid anything is stopped and goes on in the same call, because `spendOpen` is false for it.
- When Stripe does not answer, the deletion is refused with one of the two reasons, and the message names the class of Stripe's error. The brief does not name this case.
- `FundsNotSettledError` takes the usual second argument `options`, for its cause.
- The existing import from `@erp/server` in `delete.ts` was extended instead of adding a second one from the same package.
- Short additions to `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md`.

Skipped: nothing. The step makes no new kind of call to Stripe, so I read no page of docs.stripe.com.

Rule 14: no search, since the step is platform-specific. Used what is there: `stopFunds`, `settleOne`, `syncInvoice`, `openRefunds`, `continueRefund`, `isSpendOpen`, `beginRefunds`, `refundableMinor`, `isFailure`, `createStripeClient`, `FUNDS_CURRENCIES`, and the Stripe stand-in. No dependency, no copied file. The choices are the `- TADYS13b:` lines in `docs/DECISIONS.md`.
