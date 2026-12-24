STATUS: DONE

Verify: exit 0 in 2056 s

Staff can read and correct one tenant's advertising money: `advertisingFunds.funds.get`, `list`, `adjust`, `refund`, `compare`. The rules are in `packages/server/src/advertising/funds/staff.ts`; the handlers check ids, open the tenant through `staffTenantDb` and name the refusals.

## Done when

- **`staff.test.ts`** and **`funds.test.ts`**: `node autobuild/steps/verify-proof.mjs tests TADYS13d 'funds staff: overview and rows|funds staff: adjust|funds staff: money put in renews|funds staff: refund|funds staff: compare|advertisingFunds.funds|advertisingFunds.funds: refused' packages/server/test/advertising/funds/staff.test.ts packages/server-admin/test/advertising/funds.test.ts`: 2 files, 64 tests passed (51 and 13).
  - Two turns of the month: money put in on the 30th gives a charge of 0, `paid`, 31 of 31 days; at the second turn on the 5th, 24 of 28 days.
  - `funds.test.ts` runs the procedures as the database role `admin`, which the hosted staff app uses. The refund goes through the Stripe stand-in and is checked by its credit notes.
- **Staff matrix, coverage, gate, no-record-data and staff isolation suites**: `npx vitest run packages/server-admin/test/staff-roles .../coverage.test.ts .../gate .../overrides/no-record-data.test.ts .../tenant-access .../security .../boundary`: 18 files, 524 tests passed. In `gate.test.ts` and `no-record-data.test.ts` only the named lists grew, by the five procedures.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **Full verify**, once, on a rebuilt test database: exit 0; 1,965 files passed, 29 skipped; 80,532 tests passed, 54 skipped, 0 failed. No source file changed after it.
- **`node autobuild/steps/verify-proof.mjs check TADYS13d packages/server-admin/test/advertising/funds.test.ts`**: `verify-proof check TADYS13d: ok`, exit 0.

## For the reviewer and the next steps

- **TADYS13c (page), a gap to decide**: `funds.adjust` has no currency in its input. A tenant that never set a budget has none, so the correction is refused (`VALIDATION`, path `currency`), and `funds.get` answers `currency: null`. The owner's own company is such a tenant until its first `setBudget`. Its unpaid `first` charge is not made anew by money put in (contract 17.7 names the renewal only), and asking for the same budget again keeps the full-price charge. As I read the code, stopping and starting again, or asking for another budget, makes a cheaper one; I did not test that path. An optional `currency` in the input would be the direct way; I did not add it, since the interface is fixed.
- **TADYS13c**: `VALIDATION` carries `path` and the code `invalid_value` (`invalid_id` for ids, `too_many` for more than 500 lines). `diffBp` can be null. A failed refund stays in `refunds` after a retry; `refundableMinor` tells whether money still waits.
- **A closed tenant that was never stopped** is refused with `spend_open`, because spending counts as open while `stopped_at` is empty. Only the deletion (TADYS13b) stops it.
- **When Stripe does not answer before anything is booked**, `funds.refund` answers an internal error and changes nothing. When it falls silent after the booking, the call succeeds and the next one, or the job, goes on with the refund.
- **A read that is refused for a bad number or cursor** has already left its access row in the tenant's log, since the tenant is opened first.

Deviations:
- Files outside "Owns", each a small addition: `deps.ts` (`FundsError` takes an optional `path`), `refund-rows.ts` (`openRefunds` takes `withFailed`, so there is no second query), `docs/ARCHITECTURE.md` (the two rows of the staff access table).
- `REDACTED_INPUT` of `packages/server-admin/src/audit.ts` holds the reason of `funds.adjust`: it stands in the ledger row only.
- `advertising.funds.lowered` has a new cause, `adjusted`, when money is taken out. The contract lists `refund`, `dispute` and `ended`.
- `funds.refund` also goes on with refunds whose answer was lost, before it plans: no job does that for a closed tenant.
- With no fee set, or the month over, an unpaid renewal is voided and the job makes the one that is due.
- `staff.ts` exports two functions the contract does not name: `checkInvoiced` and `compareSpend`.

Skipped: nothing. No live check belongs to this step, and nothing here calls Stripe in a way earlier steps did not, so I did not read docs.stripe.com again.

Rule 14: no search, since the step is platform-specific. Used what is there: `isSpendOpen`, `beginRefunds`, `continueRefund`, `refundableMinor`, `openRefunds`, `unpaidCharges`, `renewIn`, `markVoid`, `settleVoids`, `tellFundsIn`, `feeOfTenant`, `staffTenantDb`, the staff audit scope, and the Stripe stand-in. No dependency, no copied file. The choices are the `- TADYS13d:` lines in `docs/DECISIONS.md`.
