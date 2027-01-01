STATUS: DONE

# TAB3S02c: the touch (4323, 4324, `return_wanted` on open tests, `experiment_touch`)

## Done when

1. **Need, migrations, packages/db.** `node autobuild/steps/tab3-checks.mjs needs TAB3S02c`: "has what it needs (TAB7, TAB1S08c)". `pnpm db:migrate`, `--target test`, `--target split`: 2, 2 and 3 files applied; a second run of each: `migrate: ok, 0 file(s) applied`. `pnpm test packages/db`: `Test Files 112 passed (112)`, `Tests 3265 passed (3265)`.
2. **The other suites.** `pnpm test packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/experiments packages/server-admin/test/experiments packages/server-admin/test/export-delete`: `Test Files 19 passed (19)`, `Tests 1016 passed (1016)`, the stories of TAB1 among them.
3. **`packages/server-admin/test/experiments/touch-parity.test.ts`** (3 tests): 1,920 tests (3 states, 2 watchers, 5 winners, 8 sets of dropped challengers, 4 versions, `never` or not) go through the function and through `touchEffect`, with every kind of refusal; the whole row is compared after each, and after a drop `checkTest` finds nothing. Three faults put into the function in the test database (watcher ignored, winner ignored, drop repeated) each made it fail; the function was put back afterwards. A second part runs touches at once with the real `setPlatformShares`, `stopPlatformTest` and `startPlatformTest`.
   **`packages/db/test/experiment-touch.test.ts`** (27 tests):
   - ten calls at once: ten counts, one drop, one stage, one event; the same for a watched winner
   - at once with a new stage and a stop (both orders), the start of another test, a stop with the start of the next test of the same subject, a unit being noted
   - a version dropped already, `a`, a version the test lacks, an unknown test, a draft, an ended test, a kind that watches itself
   - three challengers, one after another and all at once: every stage sums to 10,000; two days
   - owners: a platform test's id, the nil uuid, another tenant's test and its id, in both orders of who comes first; one new test id by two tenants at once
   - the deletion of the tenant in both orders, by SQL with the locks of `deleteTenant`; with the real `deleteTenant` in export-delete.test.ts, "leaves no refused act that was counted while the tenant was deleted (TAB3S02c)"
4. **Frozen list.** `pnpm contract:record` ran, its two lines are the last two of docs/DECISIONS.md, filled in as the brief says. `pnpm check:frozen`: `frozen ok: 53 frozen files match the manifest`.
5. **Phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 (check ran before the last edit of a test file, store.test.ts; the full verify after it runs it again).

Verify: exit 0 in 1266 s

Frozen files changed: packages/db/test/contract/platform-api.test.ts (the name `experiment_touch`), docs/contracts/tenancy.md (§3: `return_wanted text` in the row of `experiments_open`, new rows for `experiment_policy`, `experiment_touch_counts`, `experiment_touch`)

Rule 14: nothing generic (a definer function and two columns of this platform), so nothing was searched or copied.

Settled details:
- The function finds a platform test by its id alone, whatever kind the caller names: a drop only brings back the version in use, and the brake must not hang on a spelling.
- `INVALID_TOUCH` also for a kind of a form the table refuses (`My-Kind`) and for a null `never`.
- With a tenant, the nil uuid and another tenant's id as the test are `TEST_TAKEN`, because the acts without a test of the platform and of that tenant stand under them.
- A version the test does not have is only counted.
- A further touch of a winner whose return is wanted answers `return_wanted` again and changes nothing, as `touchEffect` says.
- The time is the database's clock after the locks, not `now()`: a call that waited for a new stage began before it. When the stage before was written by a process whose clock is ahead, the drop's stage, `droppedAt`, `updated_at` and event take that stage's `from`, so that no stage begins before the one it follows.
- Event details: `dropped` has `{ rev, stage, version, code }`, `return_wanted` has `{ rev, version, code }`.
- Lock order: without a tenant and with `never` the test's row, then the touch's row; with a tenant its row `for key share`, then the touch's row; else the touch's row only. As in TAB3-common.md, no new line in its table.
- A unit noted at the moment of the drop does not wait and may be stored with the dropped version in the stage before; 4304 takes every stage with its exact share. Every reader sees `droppedAt`, so the guard has to answer `a`.

For later steps:
- `platformApi().experiment_touch(kind, testId | null, version, code, never, tenantId | null)` answers `ExperimentTouchEffect` (`'counted' | 'dropped' | 'return_wanted'`). `TestRow`, `ExperimentRow` and `OpenTest` carry `returnWanted` from the row.
- TAB3S05: the events of the function have ids of `gen_random_uuid()`, which do not count up as those of `newId()` do. Read events by `at, id`; the `events` of the test home platform-home.ts orders by `id` alone and may show a `dropped` in the wrong place.
- TAB3S05: `dropMove` has to begin its stage no earlier than the one before, to match the SQL.
- A caller that leaves out the tenant for a tenant's test is counted as the platform's: that row has no `tenant_id`, stays after the tenant's deletion, and keeps the tenant's own count of that key and day out (`TEST_TAKEN`). The function does not look for it in the index, because the index trusts unknown ids and a wrong row there could then stop the platform's brake. `reportTouch` must always pass the tenant.

Deviations:
- packages/server/test/experiments/platform-tests.ts and packages/server-admin/test/experiments/store.test.ts, not named under Owns, got the new field: the first builds a whole `TestRow`, the second compares every column with the catalog. In store.test.ts the full row now has `returnWanted: 'floor'` and the open test has to carry it, where null was expected.
- In export-delete.test.ts the helper `somebodyWaitsFor` of TAB1's case moved to the top of the file unchanged, so that both cases use one.

Skipped: nothing.
