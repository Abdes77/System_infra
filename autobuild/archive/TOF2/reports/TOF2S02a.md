STATUS: DONE

# TOF2S02a: prices as lines in the platform database

The work is the finished patch of TOF2S02 plus the one entry in `packages/server-admin/src/lifecycle/export.ts`. Attempt 2 read all of it against the brief, found nothing to repair and changed no code. It ran the checks again.

Attempt 1 failed on three tests in `packages/server-admin/test/lifecycle/archive.test.ts`. By the orchestrator's finding they fail only in the last two hours (UTC) of a month, with or without this step. I did not touch that test or the archive code. The same shard passes now, run on 1 January between 00:05 and 00:21 UTC.

## Done when

Run in this attempt, all after 00:00 UTC on 1 January 2027:

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node tools/checks/frozen.mjs` | exit 0 |
| the plan's `test -s` and `grep` checks, but for the one that reads this report | exit 0 each |
| `ERP_SLOW_TESTS=1 pnpm test packages/db/test/platform/plan-prices` | exit 0, 2 files, 35 passed |
| `pnpm test packages/db/ packages/api-contract/ packages/api-contract-admin/` | exit 0, 248 files, 5796 passed |
| `pnpm test packages/server-admin/test/export-delete/` | exit 0, 6 files, 50 passed |
| `pnpm test packages/server/test/isolation/` | exit 0, 91 files, 4997 passed |
| `pnpm test packages/server-admin/ --shard 1/2` | exit 0, 121 files, 1571 passed, 6 skipped |
| `pnpm test packages/server-admin/ --shard 2/2` | exit 0, 122 files, 2099 passed, 2 skipped |

The cases are in `packages/db/test/platform/plan-prices.test.ts` unless another file is named.

- **A line is a record.** Three tests named O1. As the owner, every named column refuses a change, and DELETE and TRUNCATE are refused, also by cascade. `erp_admin` reads both tables and writes neither.
- **One in use.** Two tests named O2. Twenty `plan_price_use` on twenty connections leave exactly one in use, and a reader beside them only ever saw one. One that is rolled back leaves the old line in use.
- **The staff functions**, each case as `erp_migrator` and as `erp_admin`: `add`, `ready`, `use`, `stop`, `everInUse`, the sale currency in both modes, and `plan_price_hold_started` for every kind of signup the brief lists.
- **The client functions as `erp_client`**: their answers, the refusals of `signup_set_price`, and `tenant_held_price` before and after a subscription (also `incomplete` ones) and after a change of plan. The staff functions and both tables are refused.
- **Both orders of migration.** `packages/db/test/platform/plan-prices-migrate.slow.test.ts` migrates one database from nothing and gives another one 4220 after 59xx. Both end with the same tables, rights and functions. It is a slow test, so the gate does not run it; the run above did.
- **Isolation inputs, `client-functions.test.ts`, `platform-api.test.ts` and CF-7** know every new client function; those without a tenant id are in the list for that.
- **`docs/DECISIONS.md`** has the line `- TOF2S02: ...` with the seven functions, and says that no frozen file changed. It was committed before this attempt, so it is not in the diff of the working tree.
- **This report** has `Deploy:`, `Not verified:` and `## Closing block`.
- **Every short command of this step in the plan**: those above exit 0. The four shards of `packages/server/` were not run here; the brief leaves them to the gate.

Deviations:
- `Signup.priceId` is `priceId?: string`, absent without a price, as this brief says; the brief of TOF2S02 had `string | null`.
- The list of functions the client may not run, in `client-functions.test.ts`, grew by the five staff functions.
- Beyond the brief, the trigger also refuses a change of the id and the clearing of `used_from`, because `everInUse` reads it.
- `packages/db/test/platform/plan-prices-migrate.slow.test.ts` is a new file not named under "Owns"; it proves the item about the two orders of migration.
- Left open by the brief and chosen (also in `docs/DECISIONS.md`): who made a line is not part of its content for `plan_price_add`; `signup_set_price` answers true for the price a signup already has, also when the signup is no longer `started`; the alert is `critical`. Also chosen: a second Stripe id gives `PRICE_EXISTS`, and `plan_price_hold_started` of a line that is not in use gives `PRICE_NOT_IN_USE`.

Existing code: no search made; the step is platform-specific.

Refused commands: none in this attempt.

Skipped: none.

Deploy: one additive migration, `platform/4220_plan_prices.sql`, before the code (`pnpm db:migrate`). No variable and no online step.

Not verified: the four shards of `packages/server/` as a whole, of which only `test/isolation/` ran in this attempt (the report of TOF2S02 says `test/billing/` and `test/signup/` passed with the patch); a whole `pnpm verify`; how the staff page shows the alert `billing_price_differs`, which has no text of its own yet; that the archive tests fail at the end of a month, which is the orchestrator's finding and was not reproduced here.

Plan changes needed:
- S06: test `signup.priceId` for absent, not for `null`.
- S03 or S04: a text for the alert `billing_price_differs` in `packages/server-admin/src/fleet/locales/en.json`, and whether a person closes it by hand (`CLOSED_BY_PERSON` in `packages/server-admin/src/fleet/alerts.ts`).

## Closing block

Verify: not run whole; typecheck, lint, check and frozen exit 0; db, api contracts, isolation and both server-admin shards green; the four server shards are left to the gate
Browser time added: none
States: no screen in this step
Keyboard: no screen in this step
Deviations: a slow test file beside the owned ones; the trigger guards two columns more than asked
Plan changes needed: two notes, for S06 and for S03 or S04
For the chain session: the independent review is still owed; `archive.test.ts` will fail again in the last two hours (UTC) of a month until the keeper repairs it
