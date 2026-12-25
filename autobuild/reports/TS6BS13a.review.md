No changes needed.

No problem was found that needs a repair. No file was changed, no frozen contract file either. `pnpm verify` was not run again by the reviewer, because nothing changed (brief, "Done when"); the full run is the builder's (exit 0 in 2893 s). The gate command below ran typecheck, lint and check again.

## What was checked

**Item 3, the connections.** I had read the builder's report before I made my own search, so my list was not blind to it. The search was wider than the brief's pattern, over `packages/*/src/**` and `apps/**`:

- every import of `postgres` and `pg-boss`, every use of `openQueue`, `openTenantPool`, `tenantPool`, `databaseUrl`, `cachedDatabaseUrl`, `environmentUrl`, `loadReportingUrls`, `unsafeReason` and `database_endpoint` also where it is passed on without a call, raw sockets, `child_process`, and connections by an option object. All of it is in files of the builder's list or gets its pool from one of them.
- the ways round the guard. `guardRegion` looks at the role `client` only, so I looked for client code that names another role. None of packages/server, packages/jobs, apps/client and apps/worker opens a tenant database as `admin` or `migrator` outside the `testing.ts` files; `setDbRole('admin')` is in apps/admin only (and in tools/credits/run.mjs, a command).
- the queue. `openQueue` has no guard of its own. The client worker, the client drain and the readiness facts take their ids from `localDispatchIds`; the `databaseIds` seam that passes over the region is set by no file of `apps/**` or packages/server.
- the reporting copy. `unsafeReason(url, 'client')` in `proveIdentity` opens a copy by its URL; `reportingRoute` asks `guardRegion` before it.
- `withCrossRegion` is entered in packages/server/src/provision.ts only, and `sealedPool` asks the guard again after each wait.

No client path of a deployed process reaches another region outside provisioning.

**Item 1, the target.** `ensureRegionsTarget` fails when `na1` alone fails, and opens nothing. I broke the code in two ways and put it back: with `result.failed` ignored, the case "a run that fails at na1 alone" fails (and one after it); with the generated phase inside the first run, the same case fails. The restored file passes 9 of 9. The deviation (the generated phase after the files of `na1`) is right: the first run has no key, so it cannot reach `na1`. A failed item of that phase does not stop the target; it is logged, as `pnpm db:migrate` does and as the target did before.

**Item 2, the role check.** `CHECK`, `reasonOver` and `unsafeReason` stand once, in packages/db/src/role-check.ts; there is one loop over URLs; the connection has `JSON_TYPES`; `assertSafeDbRoleAt` gives no limit. The other queries that read `rolbypassrls` ask other questions.

**Item 4, the lists.** None calls one of another group. The comment at `servedDatabaseIds` is correct. Track TS6C is not on `main` (GitHub answers 404 for autobuild/archive/TS6C, 25 December 2026).

**Item 5, the fixtures.** Each of the seven equals the reviewed copy outside job `deploy`. Job `deploy` of each is byte for byte what it was before the step, and differs from the reviewed copy in its one intended fault. No `expect.txt` changed.

**Tests.** The six cases from before are unchanged; `command()` only lets a variable be removed. No assertion was dropped or loosened.

## Commands run by the reviewer

`NEON_API_KEY` unset, one after the other, all exit 0:

- `node autobuild/steps/ts6b-checks.mjs join TS6BS13a` and `frozen`: ok.
- `pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target multi --all`: ok.
- `ts6b-checks.mjs gate TS6BS13a <files>`: 833 tests of 46 files passed, none skipped; typecheck, lint and check passed.
- `ts6b-checks.mjs tests <files>`: 509 tests of 46 files passed, none skipped.
- `pnpm check:selftest`, `node tools/checks/ci-workflow.mjs`, `node tools/checks/region-sweeps.mjs`: ok.
- `pnpm kpi:k1 --gate`: 3873 cases, 0 failed, 0 leaks, 207 s (limit 240 s).
- `pnpm kpi:k2 --gate`: 23830 of 23830 cases, 100 %, 69 s (limit 100 s).

Rule 7: the step copied no file from elsewhere, so `THIRD_PARTY.md` needs no row.
