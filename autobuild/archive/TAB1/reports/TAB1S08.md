STATUS: DONE

The fleet part `experiments` runs `closing`, `purge-units` and `upkeep`; the hourly tenant job `experiments.tenant-tick` runs `resend-index` and `purge-units`; the feature key `experiments.core` starts off (in no plan, no seed and not in the test plans).

Done when:

- `pnpm test packages/server-admin/test/experiments packages/server-admin/test/fleet packages/server/test/experiments`: `Test Files 23 passed (23)`, `Tests 397 passed (397)`. New are `packages/server-admin/test/experiments/tick.test.ts` (19 tests) and `packages/server/test/experiments/tenant-tick.test.ts` (13 tests). They cover:
  - units: tests that ended 29 and 31 days ago in both homes; 5,001 old units in both; a tenant change that commits and then dies, and one that dies before the commit. On the platform side the kill between two slices is a budget that ends there, not a killed process.
  - the part: two at once (the second answers `ran: false`), the lease 119 s and 120 s after a kill, a step that throws, no step started with less than the margin.
  - closing: a tenant that lost the feature, one that has it, one that is closed, one whose database refuses, one whose database hangs, one that is gone; closing twice, two at once, and after a stop half-way; the budget that ends after page 1 of 100 tenants and the next tick that goes on with page 2; index rows that say `draft`, `running` or `ended` wrongly.
  - upkeep: a test closed when the feature is lost, its units there after 29 days and gone after 31; two queries for a tenant with nothing left (counted).
  - tenant job: 1,100 index rows sent in one run that then ends; one query when nothing is there (counted).
- `pnpm test packages/server/test/isolation/jobs.test.ts`: `Tests 53 passed (53)`, with the case `tenant job experiments.tenant-tick: runs for A while B and C hold marked rows; …`. The old test has the same id in A, B and C.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. All three ran again inside the full run.
- One full `pnpm verify` through `tab1-verify.sh`: `VERIFY-END exit 0 in 1745 s`, 1,622 test files, 62,975 tests. An earlier full run ended with exit 1: `packages/api-contract/test/contract.test.ts` lists every feature key and lacked the new one. The name was added there and the whole run repeated.
- Also run: `pnpm test:split packages/server-admin/test/experiments packages/server/test/experiments`: `Tests 289 passed (289)`. `pnpm kpi:k1 --gate` was not run (TAB1S11 counts the job's case).

Verify: exit 0 in 1745 s
Rule 14: nothing generic (rules, SQL and glue of this product), so no search. Reused: `updateCursor`, `readCursor`, `takeLease`, `releaseLease`, `fleetErrorCode`, `throttledReport`, `stopTenantTest`, `resendIndexRows`, `defineJob`, `defineSchedule`.

Settled details:
- Old units are deleted test by test, at most 100 tests and 5,000 units a slice. A first version with one statement over all tests hit the 10-second transaction limit at 5,000 units, because the database planned the join from old statistics.
- `again` is also answered after 100 tests, even when fewer than 5,000 units went.
- The walk of `closing` and `upkeep` writes its position after the work. A budget that ends goes on with the first tenant not done; a kill repeats at most one page.
- A tenant database that gives no answer in 5 seconds is reported (`no_answer`) and passed by until the next pass, and so are the other tenants of that database in that tick.
- A tenant that is gone only has index rows left; they are deleted. `upkeep` also takes closed tenants that still have the feature, because no job runs for them.
- `closeTenantTests` sends all index rows of the tenant, whatever their age. A tenant without the feature that holds a draft is visited in every pass, because its row truly says `draft`.
- A test that cannot be ended does not keep the tenant's other tests open; the failure is thrown after the index rows were sent.
- `detail` of the part holds the units of each step under its name, and `error` as `<step>:<code>`, more than one with a space between. The lease lasts 120 seconds.
- In the tenant job a step that fails does not keep the next one from running; the run then fails with the first error.

Deviations:
- `packages/server-admin/src/fleet/cursors.ts`: `duePass` was taken out of `claimPage` and `PageState` is exported, so that the rule when a pass is due exists once.
- `packages/server-admin/src/fleet/budget.ts` (new) holds `FLEET_STOP_MARGIN_MS`, `STOPPED_FOR_BUDGET` and `fleetErrorCode`; `tick.ts` still exports them. Without it `PLATFORM_TICK_STEPS` can be built in a circle of imports before its steps exist.
- `resendIndexRows` got an optional `signal`, asked between two rows, so that the 8 seconds hold inside a page of 500 too. The job sends the open tests in a first pass and once more with the others.
- Files beyond "Owns": `packages/server-admin/src/experiments/walk.ts`, `packages/server/src/experiments/work.ts`, the test helper `packages/server/test/experiments/planted-tests.ts`. Changed only by the new name: `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` (key kept out of the test plans), `packages/server/test/experiments/kinds.test.ts`, `packages/api-contract/test/contract.test.ts` (also its title).

Skipped: none. Nothing here needs an account or a key.

For later steps:
- No fault was found in the tables or functions of TAB1S03 and TAB1S04, so 4304 to 4309 are free.
- A platform step (TAB2, TAB3): a file `packages/server-admin/src/experiments/steps/<name>.ts` that exports a `PlatformTickStep`, and one entry in `PLATFORM_TICK_STEPS` (`tick.ts`). Order: returns wanted before `closingStep`; watch and confirm, then due units, then verdicts between `closingStep` and `purgeUnitsStep`. `tick.test.ts` pins the names. Take the budget constants from `../../fleet/budget.ts`, never as values from `fleet/tick.ts`. Begin no unit of work when `left()` is under `FLEET_STOP_MARGIN_MS`, answer `stopped: 'budget'` when work is left, and name cursors `<cursorPrefix>.experiments.<name>`. A new cursor needs no lease of its own.
- A tenant step (TAB2, TAB3): a file `packages/server/src/experiments/steps/<name>.ts` that exports a `TenantTickStep`, and one entry in `TENANT_TICK_STEPS` before `purgeUnitsStep`; `tenant-tick.test.ts` pins the names. The steps run only when `tenantWork` (`work.ts`) finds an open test, one moved in 31 days, or old units; a step that needs another reason adds it to that one query. `again` runs every step again a second later.
- TAB3 undoes a watched apply in `closeTest` (`close.ts`), at the comment before `stopTenantTest`.
- A new name exported from `@erp/server/experiments` goes into the list of `kinds.test.ts`.
- A test that runs the default fleet parts, or `experimentsPart()` without steps, on the shared test database must pass `tenantIds`: `closing` would otherwise end the running tests of other test files. The platform step `purge-units` knows no tenants and always works on all platform tests.
