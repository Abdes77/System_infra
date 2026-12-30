STATUS: DONE

Verify: exit 0 in 1239 s (1568 test files, 60042 tests)

K1 (`pnpm kpi:k1 --gate`, main checkout, just before the full run): exit 0, 0 leaks (2589 cases, 0 failed; tenant tables covered 108 of 108; tenant procedures 225 of 225; tenant jobs 49 of 49). `autobuild/kpi.json` was put back.

**The first full run and the first K1 in the main checkout were red**, both in the two "F-17" tests of `packages/server/test/isolation/definer-temp-types.test.ts` (verify ended with 1 after 1,238 s; K1: 2 failed cases, which it counts as 2 leaks; no row of another tenant was involved). One cause with two effects: `ads_budget_note` and `ads_exposure_put` are the first definer functions with a `bigint` argument, and the isolation tests did not know that type.
- `definer-temp-types.test.ts` refused the entries of both functions. With the orchestrator's yes its three type tables got `bigint`: the SQL name, the catalog name, and null, the lowest and highest value, 0 and -1 as hostile values. In a temporary copy that wrote down each call: 138 calls of the two functions, as erp_client and erp_admin, without shadows and with both forms; the valid call succeeds, outcomes do not differ, and no type of the caller ran as the owner.
- `client-functions.test.ts` was green for a wrong reason (found by the independent reviewer): its CF-1 case with temporary objects cast to `pg_catalog.undefined`, was refused alike in both sessions (42704) and never called the two functions. Its table `SQL_TYPE` got `bigint: 'int8'`. Checked in a temporary copy, without and with the line: 42704 before, both valid calls succeed after, and no other function is refused that way.
- No other test under `packages/server/test` or `packages/db/test` keeps such a table. Lines were only added, none loosened. My runs in lane 2 missed the fault because `definer-temp-types.test.ts` is not in the brief's list and I did not run it.

In the main checkout, after the last code change and before K1: the three isolation files 614 of 614; `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0 each. `tads-checks.mjs free`, `scope`, `attacks --step TADSS05b` and `verified TADSS05b`: `ok` each, run after the full run. No code changed after the full run. Migration 4117 was not touched in the main checkout.

Done when (all in lane 2, through its wrapper):

- **Both `db:migrate` commands twice without a change.** `pnpm db:migrate` and `pnpm db:migrate --target test`, each twice: `migrate: ok, 0 file(s) applied` all four times.
- **`ads-platform-state.test.ts`**: 43 tests pass. Fifty tenants on fifty connections at 700,000: seven true, sum 700,000, a second round changes nothing (A8-1); the higher value stays (A8-2); hints of 0, 1 and 2^53-1 change no answer and no other tenant's row; two writes of `ads_platforms` with one time, one with an earlier time and one that names none differ by 1 ms each, and so does a second trip of an open breaker; `exact` lowers under every ceiling and never raises past it; no ceiling: false; 1,000 failures of one tenant and 7 of a second do not open the breaker, the 7th of a third does, for 60 minutes (A8-3); a breaker open for ever is not shortened (A8-4); the client role is refused on the three tables (42501), the admin role is not. Besides: every constraint by name against the catalog, the clock check of each function with `p_now`, a put beside `tenants.delete`, a failure that waits for another one.
- **Do the tests bite?** Ten changes to the functions, one at a time in a scratch copy: nine were caught. The tenth, the missing lock of `ads_failure_note`, was not; the test "a failure that waits for another, not yet committed one counts it" was added for it. Run against the function without the lock, that test fails.
- **`pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete packages/server-admin/test/restore/outside.test.ts`** (covers `pnpm test packages/db packages/server-admin/test/export-delete`): exit 0, `Test Files 117 passed`, `Tests 3360 passed`, in each of the last four runs. The two runs before were red, see below.
- **`tads-checks.mjs tests`** with the four files of the brief: `Tests 659 passed (659)`, `tads-checks tests: ok`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **`tads-checks.mjs scope`, `attacks --step TADSS05b`, `free`**: `ok` each.
- Asked for by the orchestrator: `pnpm test packages/server/test/advertising`: exit 0, `Test Files 6 passed (6)`, `Tests 126 passed (126)`. And `pnpm test tools/test/vitest-projects.test.ts`: 58 passed.

After the runs of the third and fifth item only a comment in `vitest.config.ts` and documents changed; the three `--only` phases, both migrations, `ads-platform-state`, `ads-due`, `vitest-projects`, the advertising folder and `scope` ran again after it.

Two red runs on the way:
- Run 1: the `afterAll` of `storage-default.test.ts` ran over 10 s (TADS-F2, line added in `autobuild/FINDINGS.md`); it passes alone and in the five later runs. Its cause is not shown.
- Run 2: A8-1 and two tests of `packages/db/test/contract/platform-api.test.ts` ran over 5 s. Measured cause of a fault of this step: the fifty connections, beside the 46 to 59 of the rest, reach the 97 that the local server gives our roles (104 processes seen, usual peak 59), and the driver then waits and tries again in silence. The file now runs in `node-alone`; no limit was raised, no retry added. Two runs since then: green, at most 59.

Rule 14: no search made; this is platform code of our own (definer functions, limits over all tenants). Used what exists: `platform.ads_checked_now` (TADSS05a), `scratchDatabases`, `attackCase`, `deleteTenant`, the project `node-alone`. No package added, nothing copied.

Deviations: six, all small
- `packages/server/test/isolation-inputs/types.ts`: the list of argument types got `bigint`, which the two entries use; `packages/server/test/isolation/definer-temp-types.test.ts` and `client-functions.test.ts` got the same type in their tables (above).
- `vitest.config.ts` (not under "Owns"): one line in `ALONE_FILES` and its comment, for the reason above.
- `packages/server/test/isolation/world.ts`: planted rows and fingerprint of `ads_exposure` and `ads_failures`, as TADSS05a did for `ads_due`; `packages/db/src/ads-lists.ts`: the two lists the database checks too.
- `ads_exposure_put` without `exact` compares the ceiling with the higher of the old and the new value, because that is what is stored. It differs from the brief's words only after staff lowered the ceiling: a small wish is then refused until the exact number is written.
- Refusals the brief does not name: `UNKNOWN_PLATFORM` (also for a missing row `all`, so that "not stopped" is never a guess), `INVALID_AMOUNT`, `INVALID_REASON`, and a transaction that is not read committed for `ads_exposure_put` and `ads_failure_note`.
- The migration was corrected once after it had been applied here (`search_path` of the trigger function), and the lane's databases were built again (contract section 5).

The machine restarted during the work and the lane's PostgreSQL was gone; it was started again with the orchestrator's own `lane-up.sh 2`. One read-only query (`show data_directory`, the list of databases) ran before the lane was up and reached the main PostgreSQL; nothing was written there.

For the reviewer:
- Locks: the row of `ads_platforms`, then the tenant's row; the tenant itself only by the foreign key, after it. `tenants.delete` takes row, then tenant, never `ads_platforms`. Old failures are cleared with `skip locked`.
- A number can end too low in two ways: `exact` without the lock on `ads_settings` (comment of the typed method), and an exact value above the ceiling, which is refused so that the lower old one stays (settled by the brief; the caller must raise an alarm on false).
- The exposure of a closed tenant stays in the sum until it is deleted, since a closed tenant writes nothing: too high, and it takes room from the others until then.
- While a breaker of 60 minutes is open, each failure that still finds more than 20 moves its end; one tenant alone can do so for at most the 10 minutes in which the others' failures count.
- `docs/THREAT_MODEL.md`, row `CF-8 (TADSS05b)`: what SQL run as `erp_client` could do.

Provides: on `platformApi()` of `@erp/db`: `ads_platform_state(platform: AdsPlatformKey | 'all', now: string | null): Promise<AdsPlatformState>`, `ads_exposure_put(tenantId, usdCents: number, exact?: boolean): Promise<boolean>`, `ads_budget_note(tenantId, usdCents: number): Promise<void>`, `ads_failure_note(platform: AdsPlatformKey, tenantId, now: string | null): Promise<boolean>`, `ads_breaker_open(platform: AdsPlatformKey, tenantId, reason: 'over_limit', now: string | null): Promise<boolean>`
- Exported from `@erp/db`: `ADS_PLATFORM_KEYS`, `type AdsPlatformKey`, `ADS_BREAKER_REASONS`, `type AdsBreakerReason`. `type AdsPlatformState` (`{ stopped, sealed, breaker }`). Error codes `UNKNOWN_PLATFORM`, `INVALID_AMOUNT`, `INVALID_REASON`.
- Drizzle: `adsPlatforms`, `adsExposure`, `adsFailures`.
- For TADSS19b: `stopped_by` is the staff user's uuid; `breaker_until` and `breaker_reason` are set and cleared together (a check); the ceiling only on `all`; `updated_at` is moved by a trigger.

Size: about 555 lines of code (326 of them the migration) + about 915 of tests.

Skipped: none. No live check and no screen in this step.
