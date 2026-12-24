No changes needed.

No source file, test or document of the step was changed, so the builder's full run still counts: `verify-proof.mjs check TADYS12b packages/server/test/advertising/funds/closeout.test.ts` passes. I did not make a full `pnpm verify` of my own. The one line I added is the row in `autobuild/FABLE_OWED.md` that the brief asks for.

## What was checked

**Ending collection while the key is on.** I wrote four temporary cases, ran them (all passed) and removed them:

- A budget set between the job's second question about the key and its lock: collection goes on with the new budget.
- The return of the key noted in that same gap: collection goes on.
- A key that is on whenever the closing job runs is never ended by it, also after the 7 days.
- The two jobs at once, two runs of each, eight times over: never more than one end, and the end agrees with `renew`.

What remains is the moment between the second question and the commit, as the builder's report says. The key is in the platform schema and the money in the tenant's, so one transaction cannot cover both.

**Keeping money for ever with a key that goes on and off.** A return that `advertising.funds` does not see does not restart the count: with a key that came on for a moment each day, collection ended at 7 days. A return that it does see restarts it, as the brief lays down, so a key that is back at least once a week keeps the money here. That is the brief's rule and not an error of the step; while the key is on, the tenant can use the money or stop.

**The tests fail without the code.** With the end taken out of the closing job, 13 cases fail, 10 of them in `the key stays away`. With the decision under the lock taken out, one fails (`workers at once`). Both files were put back.

**The markers.** I read the queries on `tenant.ads_funds` in `packages/server/src/advertising/funds`. None takes a row of 0 of kind `adjusted` for money, a day of spending or a gift. `paidDays` counts only `adjusted` rows above 0, and refunds go by charge.

**`advertisingFunds.fees.setTenant`.** It opens the tenant with the same database role as before, after the check that the tenant exists, and now writes the access row first. This is how the other staff procedures do it, and the guard is unchanged.

**The rest.** Existing expectations are unchanged: the only lines removed from tests are imports. No frozen contract file changed. Nothing was copied and no dependency was added, so `THIRD_PARTY.md` needs no row. I found no stubs.

## Commands

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `pnpm test packages/server/test/advertising packages/server/test/isolation-jobs packages/server-admin/test/advertising packages/server-admin/test/tenant-access` | exit 0, 35 files, 1,429 tests |
| `pnpm test packages/server/test/isolation/jobs -t "advertising"` (the isolation cases whose name has "advertising") | exit 0, 2 passed, the others not selected |
| `node autobuild/steps/verify-proof.mjs check TADYS12b packages/server/test/advertising/funds/closeout.test.ts` | ok |

## Notes, no change made

- Low: a marker in an empty ledger binds the tenant to its currency. The brief asks for this booking, it needs a budget in force without any payment, and it is in `docs/DECISIONS.md`.
- For the chain session: the brief of TADYS13d still says `getTenantDb` for staff procedures. The guard on `main` refuses that; it must be `staffTenantDb`.

Rule 14: nothing searched, nothing used.
