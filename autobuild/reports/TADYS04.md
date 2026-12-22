STATUS: DONE

TADYS04: the fee: resolving it, and staff setting it.

Verify: exit 0 in 1479 s

## Done when

1. **`fee.test.ts`, title `fee: resolving`** (29 tests): override, plan, neither, 0 at either level; half cents both ways and on both sides of zero; the largest safe amount at five percentages against exact `bigint` values (plain floating point gets at least two of them wrong). Also in the database: `feeOfTenant`, the missing row made, the audit row, and refusals.
2. **`fees.test.ts`, titles `advertisingFunds.fees` (4) and `advertisingFunds.fees: refused` (5)**: each procedure with every permission but its own is 403; `support` can list and not set; bad numbers, unknown plan, malformed and unknown tenant. The refused calls leave no value, no staff audit row and no tenant audit row. One case inserts a charge and shows that its row is not rewritten when both fees change.
   `node autobuild/steps/verify-proof.mjs tests TADYS04 'fee: resolving|advertisingFunds.fees|advertisingFunds.fees: refused' <both files>`: 38 passed.
3. **Staff matrix, coverage, gate, no-record-data, contract and isolation suites** pass in the full run. Only the named lists grew: the group list and its title, `advertising.money`, three handlers, three inputs.
4. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. The repository does not type-check test files, so I ran `tsc` on the two new ones: no error in them (one older error, in `test/overrides/support.ts`: an import without types). `fees.test.ts` had one small edit after that.
5. **Full run**: one, `exit 0 in 1479 s`, 50,838 passed, 46 skipped, 0 failed; no source file changed after it.
   `node autobuild/steps/verify-proof.mjs check TADYS04 packages/server-admin/test/advertising/fees.test.ts` is run on this report.

## Seen on the way

- `packages/server/test/isolation/offline.test.ts`, "T21B grants: each of the nine procedures answers each caller as design 5.3 says", went over its 5 s limit once in a partial run, while I had the type check and the linter running beside it. It passes in the next run with only `fees.test.ts` beside it, and in the full run. Not edited.
- Before the full run I cleared the closed tenants of the local test database with `tools/db/prune-test-tenants.mjs --all` (2,322 deleted), because they had made a run of TADYS03 time out.

## For the reviewer

- **Tenant named:** `fees.setTenant` uses only the `tenantId` of its input, for the lookup in `platform.tenants` and for `getTenantDb`.
- **Two audit rows, two transactions.** The override and the tenant's audit row commit together. The app then writes the `platform.staff_audit` row, as for `tenantConfig.*`; if that write failed, the change would stand with only the tenant's row, which holds the staff id.
- **Closed tenants** can get an override, as with `overrides.*`.
- In `audit.list` staff see that `feeBp` changed, not the values: `cleanDetail` hides them. The staff audit row holds the new value.

## Deviations:

- `setFeeOverride` refuses an actor without a staff id (`ForbiddenError`). The contract does not ask for it. A later test that sets an override needs a staff actor.
- `feeOf` and `setFeeOverride` throw `RangeError` for a percentage outside 0 to 10,000 or not whole, and `feeOf` for an amount that is no safe integer.
- A number outside the schema is answered with 400, as for every staff procedure, not with `VALIDATION` (422).
- The choices are in `docs/DECISIONS.md`, six lines `- TADYS04:`.

## Rule 14:

Nothing searched: the step is specific to the product. Used from the repository: `roundHalfAway` of `@erp/money`, `commitChange`, `getTenantDb`, `platformApi`, `lockFunding` and `saveFunding` of `book.ts`, `toMinor` of `ledger.ts`, `adminProcedure`, `impl`, `context.audit`, `PLAN_KEY`. No file copied, no dependency added.

## Skipped:

No live check. One screen is left out (rule 16), for `autobuild/UI_DEFERRED.md`:

- TADY, TADYS04: staff see the fee of every plan ("not set" and 0 shown apart), set it, and give one tenant its own fee or take it back; calls `advertisingFunds.fees.list`, `.setPlan`, `.setTenant`. No procedure reads one tenant's fee yet; `funds.get` (S13a) will.
