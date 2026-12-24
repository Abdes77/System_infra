STATUS: DONE

# TAB1S08c: repairs from the early review of tables, functions and the tenant home

M1, S1, S2, S3 and S5 are repaired. S4 is left as it is, because the brief's condition for the repair does not hold (see `For later steps:`).

Verify: exit 0 in 1688 s

Findings: M1, S1, S2, S3, S5 repaired; S4 not repaired
- M1 repaired in `packages/db/migrations/platform/4304_experiments_repairs.sql` with the one condition of the finding; the rest of `experiment_unit_note` is the text of 4303, grants repeated. **One gap stays:** when the visitor's call and the person's call run at the very same moment, both can still count (see `For later steps:`).
- S1 repaired in 4304 (platform) and `packages/db/migrations/tenant/4305_tenant_experiments_repairs.sql` (tenant): DELETE on the tests revoked from the app roles; both guards also refuse a changed `id` after the start and any other `state` after `ended`. `client-role.extras.json` and the rights case follow.
- S2 repaired in `packages/server/src/experiments/{moves,tenant-store}.ts` and `packages/server-admin/src/experiments/store.ts`: an optional `rev`; given and not the stored one: `changed_since`.
- S3 repaired in `packages/server-admin/src/procedures/delete.ts`: the index and switch rows go after the row in `platform.tenants`.
- S4 not repaired: there is no one place in server-admin where the feature is taken.
- S5 repaired: the four rows are in `docs/contracts/tenancy.md` section 3, recorded in `tools/contract-frozen.json` and `docs/DECISIONS.md`.

## Done when

**Every repair has a case that fails without it.** Tried, each time with only the repair taken away:
- M1 and S1: the old functions, guards and rights were put back in the local test database, and four files run (`experiments-functions`, `experiments-tables`, and both `client-role` tests): 44 failed, 120 passed. With the repairs: 164 passed. The databases were dropped and set up anew afterwards.
  - M1: 7 of the 44. A visitor noted with the person's id, while the test runs, after the last day of intake, while it waits, while it is watched; another user and a second unit of the same user; calls at once before and after the last day of intake.
  - S1: the other 37. A changed id, an ended test that begins again, a deletion per app role and home, the rights, and the two lists of rights.
- S2: with the comparison switched off, the refusal cases in `packages/server-admin/test/experiments/store.test.ts` (2) and `packages/server/test/experiments/tenant-store.test.ts` (1) fail. Three more cases of `store.test.ts` then ran into their timeout; all pass with the repair.
- S3: with the old `delete.ts`, the case with two sessions in `packages/server-admin/test/export-delete/export-delete.test.ts` fails: 1 index row left, 0 expected.
- S5: the text check of the plan (a row per function) holds; a document has no failing test.
- Cases that also pass without the repair, kept as guards: `a visitor and the person it names, noted at once: as if one of the two came first` (20 rounds of the two calls of M1 at once), the second half of the S3 case (a put during an uncommitted deletion gets `TENANT_NOT_FOUND`), and the case that a caller without a `rev` is not asked.

**Commands**, on databases set up from nothing:
- `pnpm db:migrate`, `--target test`, `--target split`: exit 0 each; 4304 and 4305 applied.
- `pnpm test packages/db`: 109 files, 3,109 tests passed.
- `tab1-checks.mjs told tenant life,index,units …`: `28 stories passed for tenant`; `told platform life,units …`: `28 stories passed for platform`.
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments` with the isolation files `platform-api.test.ts` and `client-functions.test.ts`: 14 files, 896 tests passed.
- `pnpm test:split packages/server/test/experiments`: 137 passed. Also split, not asked: the two db test files and `packages/server-admin/test/experiments`: 341 passed.
- Deletion and restore of a tenant: `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/restore packages/server/test/isolation/tenant-restore.test.ts`: 156 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm check:frozen`: `53 frozen files match the manifest`.
- One full `pnpm verify`: `VERIFY-END exit 0 in 1688 s`, 1,622 files (26 skipped), 62,998 tests (48 skipped). The run of TAB1S08b skipped the same numbers.

Frozen files changed: `docs/contracts/tenancy.md` (section 3, four new rows; record line in `docs/DECISIONS.md` naming `autobuild/reports/TAB1S08c.review.md`)

Rule 14: nothing generic (SQL, guards and glue of this product), so no search and nothing copied.

Settled details:
- Platform home: `rev` is the last argument of `setPlatformShares` and `stopPlatformTest`, after `now`. Tenant home: `opts.rev`.
- `rev` is compared after the state, so an ended test stays `wrong_state`, and before the look whether the test has these shares already: a caller with an old view gets `changed_since` even for the same shares.
- No app role deletes a test, drafts included. No store function deletes a draft, so nothing had to change for that.
- The state of an ended test is fixed; its other fields that were free (name, `rev`, outcome) stay free, as the finding asks.
- The second row in `tenancy.md` says one thing more than the text of the finding: a visitor's row that another call has not committed yet counts as none. The other three rows are the finding's text, checked against the functions.

Deviations: the platform home has no options object, so its `rev` is a positional argument (above). None otherwise.

Skipped: none.

For later steps:
- **M1, what remains:** `experiment_unit_note` for a visitor and for the person it names, sent at the very same moment, can still leave both counted, the person with a draw of their own. The person's call cannot see a row that is not committed; the result equals "the person came first". This was so before the repair too, also for a visitor without a user. TAB3 (`armFor`) should await the visitor's note before it notes the person. Closing it in the database needs more than the finding's one condition, because a visitor noted after the person counts too.
- After M1, `before` may also name another unit of the same user that still counts, not only a visitor: that unit is then taken over.
- S4: the feature `experiments.core` leaves a tenant in several places: in server-admin `overrides.setPlan`, `overrides.setFeature` and `plans.setFeature` (every tenant of a plan at once); in the client server `tenant_set_plan` from `billing/change.ts` and `billing/events.ts`. Closing a tenant is separate again (`tenants.ts`, `billing_advance`). Still open: a test of which every index write failed, whose tenant loses the feature before the next hourly run, is neither closed nor purged until the feature returns. Rare; TAB1S11 may accept it or have the walk also look at tenants without index rows.
- TAB1S09: the input of `experiments.setShares` and `experiments.stop` has no `rev`. The stores take one now; staff who decide on a screen should send it. `experiments.switch` for one tenant should lock the tenant's row (`for key share`) in its transaction, as `experiment_index_put` does; otherwise a switch written during a deletion outlives the tenant.
- A kind that decides on what it read (TAB2, TAB3) passes the `rev` it read to new shares and stop.
- Migrations 4306 to 4309 are free.
