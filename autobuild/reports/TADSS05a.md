STATUS: DONE

Verify: exit 0 in 1447 s (1561 test files, 59763 tests)

Done when:

- **`ads_due_tenants`: limits, order, lock.** `pnpm test packages/db/test/ads-due.test.ts`: `Tests 32 passed (32)`. Limits 1 and 1,000 pass; 0, 1,001, -1 and null are `INVALID_LIMIT`. 30 tenants with mixed and equal times, stored in the opposite order of their ids, come in the order of `due_at`, then of id, over three calls of 10. Behind an `access exclusive` lock of another connection the typed method throws (57014) within 5 s, no row has moved, the connection whose statement was stopped (a pool of one) answers with `statement_timeout` back at 0, and the next call names the tenant.
- **Both `db:migrate` commands twice without a change.** `pnpm db:migrate` and `pnpm db:migrate --target test`, each run twice: `migrate: ok, 0 file(s) applied` all four times.
- **`ads-due.test.ts`.** Fifty calls on ten connections take 120 tenants once each; two databases; a next time of 180 minutes stays; a wake-up before the claim, between claim and begin, during a run and after it; the orders of put, claim, begin and done on two connections with the first not committed.
- **The lost send.** Attack case A7-11 in the same file: begin, put, claim with its send dropped, done with 180 minutes: due again 10 minutes after the claim; the next begin and done move it 180 minutes; a tenant without a wake-up is not due before its 180.
- **The clock.** 40 days ahead passes with the row of `ads_test_clock` and is `ADS_CLOCK` without it; 4 minutes pass and 6 do not, both ways; neither app role can insert the row (42501) or run the check function; the client role is refused on `ads_due`, the admin role is not. Attack case A7-10 runs the same on the shared database in `client-functions.test.ts`.
- **`pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete packages/server-admin/test/restore/outside.test.ts`**: exit 0, `Test Files 116 passed`, `Tests 3314 passed`. This also covers `pnpm test packages/db packages/server-admin/test/export-delete`. Two tests were changed afterwards (A7-10, A7-11); they ran in the commands below and in the full run.
- **`pnpm test packages/server/test/isolation/platform-api.test.ts`**: exit 0, `Tests 571 passed (571)`.
- **`node autobuild/steps/tads-checks.mjs tests …`** with the four files of the brief: `Tests 634 passed (634)`, `tads-checks tests: ok`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **`tads-checks.mjs scope`, `attacks --step TADSS05a`, `free`**: `ok` each. `attacks` was red at first, because A7-10 and A7-11 name this step and no test ran them; both run now.
- **`save TADSS05a`**: the line `Verify:` above, on the first run. No code changed after it.
- Besides: `pnpm kpi:k1 --gate` exit 0, 0 leaks in 2572 cases (it wrote `autobuild/kpi.json`).

One red run on the way: in a `pnpm test packages/db` beside a second test run, the `afterAll` of `packages/db/test/storage-default.test.ts` (not of this track) ran over its 10 s. It passes alone, in the next whole run and in the full run; written down as TADS-F2 in `autobuild/FINDINGS.md`.

Rule 14: no search made; this is tenant and platform code of our own (due rows, definer functions, isolation). Used what exists: `postgres` transactions, `scratchDatabases` of `packages/db/test/dated/scratch.ts`, `deleteTenant`. No package added, nothing copied.

Deviations:
- `packages/server/test/isolation/world.ts` is not under "Owns" and got 7 lines: each world tenant has a planted row in `ads_due`, and the fingerprint reads the table. Without them the checks "nothing of B changed" would not see this table.
- `ads_due_done` for a tenant without a row makes one; the brief says only for `ads_due_begin` what happens without a row. Reason in `docs/DECISIONS.md`.
- `platform-api.ts` has a small helper, `withinLimits`, exported from the file but not from the package, so that a test can prove "a connection that never comes" and "an answer after the limit" with 100 ms in place of 5 s. The typed method uses it with 3 s and 5 s; the lock case runs with those real limits.
- The test imports `attackCase` from `packages/server/test/advertising/attacks/cases.ts` by path, as `server-admin` tests import from `packages/db/test`.
- The migration was changed once after it had been applied here (a comment only), so the local databases were dropped and built again as section 5 of the contract file says.

For the reviewer:
- A begin does not see or await a put that is not committed yet: the wake-up stays, which costs one run too many and never loses one (tested).
- The rule assumes that runs of one tenant and kind never overlap, which the queue's exclusive key gives. If two did, the second begin would take a mark that the first run's done then moves 180 minutes ahead.
- `docs/THREAT_MODEL.md` has the row `CF-8 (TADSS05a)` with what stays open for SQL run as `erp_client`: delaying a tenant's run, or seeing which tenants are due.

Provides: from `@erp/db`: `ADS_DUE_KINDS`, `type AdsDueKind`; on `platformApi()`: `ads_due_put(tenantId, kind, dueAt: string): Promise<void>`, `ads_due_tenants(kind, limit, databaseId, now: string | null): Promise<string[]>`, `ads_due_begin(tenantId, kind): Promise<void>`, `ads_due_done(tenantId, kind, nextDueAt: string): Promise<void>`; the error code `ADS_CLOCK`
- Times are ISO texts, what `adsNow()` answers.
- In the database, for TADSS05b: `platform.ads_checked_now(p_now pg_catalog.timestamptz) returns pg_catalog.timestamptz` (null gives the database's time, else `ADS_CLOCK` when more than 5 minutes off without the row of the test clock). Only a definer function of `erp_migrator` can call it.
- In a scratch database a test opens the clock as the migrator: `insert into platform.ads_test_clock values (true)`.
- Drizzle: `adsDue`, `adsTestClock` in `packages/db/src/schema/platform.ts`.

Size: about 365 lines of code (195 of them the migration) + about 810 of tests.

Skipped: none. No live check and no screen in this step.
