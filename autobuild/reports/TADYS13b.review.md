Verify: exit 0 in 1910 s

No fault was found in the code. One missing assertion was added to a test. One limit of the hosted staff app is left open and described below: a tenant with very many advertising invoices may not get through a deletion there.

## Problems found

| # | How serious | Problem | Change |
| --- | --- | --- | --- |
| 1 | test gap | No test looked at the day on which the money goes back after the deletion's own stop. With `refundNow: false` (30 days in place of 7) everything passed. The deletion itself does not read that day; the job does when the tenant is opened again. The code was right. | `packages/server/test/advertising/funds/deletion.test.ts`, "closed and never stopped ...", checks `refundAfter`. The planted fault is now caught. |
| 2 | low, not changed | **Time limit of the hosted staff app.** Every call reads every invoice of the tenant again, one after the other, with at least five calls to Stripe for a paid one. `tools/build/functions.mjs` ends a request after 30 seconds, and the next call begins at the first invoice again. If Stripe takes 100 to 200 ms for a call, the limit lies at roughly 30 to 60 paid invoices. That is an estimate; I measured nothing. | None. Contract section 13 asks for the sync of every charge in each call. See "Left as it is". |

`autobuild/FABLE_OWED.md` has one more line, as the brief asks. No frozen contract file was changed by the step or by this review. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## A refusal at each point

| Where it is refused | What has happened by then |
| --- | --- |
| Stripe silent at a void | Collection has ended and the charge is void with us. The next call tells Stripe. Nothing is cancelled or removed. |
| Spending open | Collection has ended, unpaid invoices are void. Lead finding was not asked, so its month is not closed. |
| Lead finding open | What it booked is kept; no refund is planned. |
| Refund on its way, or its answer lost | The money is off our ledger and the refund has its row. The next call looks at Stripe first, so it is paid back once. |
| Refund failed | The money is on the ledger again. The deletion does not repeat a refund that failed at the card; staff do, or book it out. |
| Cancelling a subscription fails afterwards | The money is settled already; the next call finds nothing left to pay back. |
| Removal breaks off after the tenant's rows are gone | The next call finds no rows, or no tenant, and passes. |

Paid twice: I found no way by the code alone. If staff pay by hand, they must book the amount out (`funds.adjust`) before anyone calls the deletion again: a refund that Stripe refused before it made anything is planned anew by each call.

A tenant that can never be deleted: apart from problem 2, every wait ends after 35 days or by something staff can do. The exceptions the builder names are right: a refund Stripe keeps waiting, and a Stripe customer id that was changed on our side.

## Planted faults

28 faults, one at a time, each against `deletion.test.ts`, `staff.test.ts`, `delete-advertising.test.ts` and the staff app's `funds.test.ts`, each taken out again. 27 are caught, one of them only since the new assertion; 1 is not.

**Order of settling, cancelling and removing**

| Fault | Tests that failed |
| --- | --- |
| settled after the subscriptions are cancelled; after the files are removed | 2; 2 |
| spending not asked; asked after lead finding and the refund | 11; 8 |
| the stop comes last | 13 |
| the open share of lead finding ignored | 5 |
| the refund gets the cause `stopped`, so lead finding is not asked when nothing is left | 3 |
| the stop with 30 days | 0 at first; now 1 |
| open refunds not followed | 1 |
| voids not settled again; the unpaid charge of a stopped tenant left | 1; 1 |

**Refusals**

| Fault | Tests that failed |
| --- | --- |
| an open refund is no reason; refundable money is no reason | 6; 3 |
| an error of Stripe lets the deletion go on; its reason does not look at open refunds | 3; 1 |
| the procedure does not answer `CONFLICT`; always the same reason | 2; 1 |
| `cancelSubscriptions: false` settles too | 1 |
| the shared Stripe client in place of a fresh one | 1 |
| charges not looked at; the ledger not looked at, when asking whether there is money | 4; 2 |

**Tenant boundary**

| Fault | Tests that failed |
| --- | --- |
| the tenant id used as sent (capitals) | 1 |
| a tenant the platform does not know is not passed | 1 |
| the money of any tenant counts (no `tenant_id` in both halves of `hasMoney`) | 0 |

The last one changes nothing, because the row protection of the tables hides other tenants' rows. The builder supposed this without testing it. I tested it: as a new tenant, `count(*)` without any filter gave 0 on `ads_funds` and `ads_charges`, for the role `erp_client` and for `erp_admin`, while the test database held 19,216 rows of `ads_funds` from 3,114 tenants. So no test can catch it, and none was added.

**First correction**

| Fault | Tests that failed |
| --- | --- |
| the given currency goes before the tenant's; another than the tenant's passes | 3; 3 |
| any text is a currency | 2 |
| the currency of the funding row not looked at | 1 |

## Callers and readers followed

- `settleFundsForDeletion`: called by `deleteTenant` alone. `deleteTenant` is called by `tenants.delete`, `tools/rehearse/restore.mjs`, `tools/db/prune-test-tenants.mjs` and tests. The rehearsal passes no option, so its tenant is settled too; without advertising rows that costs two reads.
- `FundsNotSettledError`: read by `tenants.delete` alone.
- `adjustFunds`: called by `funds.adjust` alone. The handler passes the whole input on, so `currency` arrives without a change in `procedures/advertising/funds.ts`.
- `beginRefunds`, `continueRefund`, `openRefunds`, `settleOne`, `stopFunds`, `isSpendOpen`: used as the job and staff use them; none was changed.
- `tenant_runtime` answers for a tenant of any status, so a closed tenant is never taken for one that is gone.
- The factories in `packages/db/test/tenant-rows.ts` now give a settled tenant. That deviation is needed: `export-delete.test.ts` expects one call to delete a tenant with a row in every table. The case about column defaults takes the two members off and proves the same as before.

## Left as it is, for the next steps

- **Problem 2.** The spec of T11F turns `tenants.delete` into an operation that runs in the background, which should remove the limit; I searched that spec and did not read it whole. Until then, `deleteTenant` can be run from a process without the limit. If the call must stay within a request, read several invoices at once, or leave out those read a few minutes ago; the second needs a change of contract section 13.
- **T11F** also has to treat `FundsNotSettledError` as "wait and ask again", not as a failed operation, since it is the usual answer for the first 7 days.
- **Part 39** has to register its share port in the staff app too. Without it a tenant with the key `finder.core` counts as `open`, and its deletion waits the full 35 days.
- **Money on an invoice that does not match its charge** raises the alarm `invoice_mismatch` but does not hold the deletion. The spec does not name the case.
- The staff app's dialog still shows its general text for both reasons, as the builder says.

## What I ran

| Command | Result |
| --- | --- |
| `npx vitest run` on `deletion.test.ts`, `staff.test.ts`, and `advertising`, `export-delete`, `restore` of `packages/server-admin/test`, before any change | 22 files, 255 tests passed |
| the 28 planted faults, each with the four files named above | as above |
| a temporary test of the row protection, removed again | 0 rows for both roles |
| `npx vitest run` on `deletion.test.ts` with the new assertion | 20 tests passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `dropdb erp_test`, `pnpm db:setup`, `pnpm db:migrate --target test` | exit 0, 173 migrations applied |
| `node autobuild/steps/verify-proof.mjs run TADYS13b`, once, after the last source change | exit 0 in 1910 s; 1,967 files passed, 29 skipped; 80,563 tests passed, 54 skipped, 0 failed |
| `node autobuild/steps/verify-proof.mjs check TADYS13b packages/server-admin/test/export-delete/delete-advertising.test.ts` | `ok` |
| `node autobuild/steps/verify-proof.mjs tests TADYS13b ...`, as in the plan | exit 0, 255 tests passed |

After the last fault `git diff` shows only the changes named here, besides the orchestrator's `state.json`. No test process was left running.

## What I read

- `autobuild/steps/TADYS13b.md`; `TADY-contract.md` sections 13 and 17.6; Q41.522 in `autobuild/SPEC.md`; the builder's report; the review of TADYS13d; the step's entry in `autobuild/plan.json`; `autobuild/steps/verify-proof.mjs` in part; `autobuild/specs/T11F/SPEC.md` only by search
- The whole diff of the step, `state.json` apart
- In `packages/server/src/advertising/funds/`, in full or nearly so: `deletion.ts`, `staff.ts`, `stop.ts`, `refund.ts`, `refund-rows.ts`, `spend.ts`, `sync.ts`, `set-budget.ts`, `charges.ts`, `attempt.ts`, `job.ts`, `share.ts`, `book.ts`, `deps.ts`, `failure.ts`, `invoice.ts`. In part: `dispute.ts`; `key-off.ts` only by search. Also `advertising/share-port.ts`
- `packages/server-admin/src/procedures/delete.ts`, `procedures/advertising/funds.ts`, `tenant-access.ts`
- `packages/server/src/billing/stripe.ts`, `packages/db/src/tenant-db.ts`, `packages/db/src/platform-api.ts`, migration 0090 of the platform (`tenant_runtime`) and `tools/build/functions.mjs`, each in part; `apps/admin/vercel.json`
- Tests: `deletion.test.ts`, `delete-advertising.test.ts`, `packages/server-admin/test/advertising/support.ts`; in part `funds/support.ts` and `object-order.test.ts`
