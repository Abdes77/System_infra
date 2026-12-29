STATUS: DONE

# TS7BS08 · Join the early steps to the merged registry and standby

The six files of the first check are all there. New: `packages/db/test/regions/registry-env.test.ts` (10 cases) and three lines in docs/DECISIONS.md. No source file changed: no case showed a fault in what TS7BS01 to TS7BS07 built, and no migration 3113 was needed.

Verify: exit 0 in 1274 s

## Done when

1. `pnpm verify`: one full run to its end, `verify: ok in 1274.1 s`, exit 0 (.tmp/ts7b-verify.log). An earlier run was stopped by me after about 17 s to correct an assertion of the new test (see "For the reviewer"); it is not counted.
2. `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target multi`: each exit 0, "migrate: ok, 0 file(s) applied" twice.
3. `pnpm test packages/db/test/regions/registry-env.test.ts`: 10 passed. The process environment holds only `APP_REGION=na`, `PLATFORM_DATABASE_URL` and `DATABASE_SECRET_KEYS`; `na1` is a second scratch database, registered with region `na` through the functions of `pnpm db:databases`.

   | Function | `na` | `eu` |
   | --- | --- | --- |
   | `environmentUrl` | undefined for `main` and `na1`, roles `client` and `dispatch` | `main` from the variable |
   | `configuredDatabaseIds` | `[]` | `['main']` |
   | `tenantDatabaseIds` | `['na1']`; `[]` for region `eu` and for `dispatch` | `['main']` for region `eu`, `['main', 'na1']` without a region |
   | `databaseUrl` | `na1` from its credential; `main` is `UnknownDatabaseError` | `main` from the variable |
   | `dispatchDatabaseIds` | `[]`; `['na1']` with `DISPATCH_TENANT_DATABASE_URL_NA1` | `['main']` |
   | `openTenantPool` | reads `na1` as `erp_client`; an unknown id is `UnknownDatabaseError`; `main` is refused, not for a missing variable | reads `main` |

   Also: a tenant of `na` is placed on `na1` and read there through `tenantDbFor`. Without the key, with an empty one or with another one, the three functions that open a credential fail with `SealError` ("the sealed value cannot be opened"). Under `eu`, empty and unset without `TENANT_DATABASE_URL`, the errors are the ones of before. Every caught error and every warning is searched for the URLs, passwords and keys of the file.
4. `pnpm test packages/db/test/regions`: 4 files, 44 passed. `pnpm test packages/server/test/regions packages/jobs/test/region-loops.test.ts`: 7 files, 110 passed. `pnpm test packages/db/test/registry`: 9 files, 99 passed.
5. `node tools/checks/frozen.mjs`: "frozen ok: 53 frozen files match the manifest", exit 0.

Flaky: none

Plan changes needed: none (the read, interface and "Done when" sections of TS7BS09 to TS7BS16 were compared, as far as they concern these functions)

## For the reviewer

- Two changes of packages/db/src/env.ts were tried and put back (`git diff packages/db/src` is empty). Both were tried before the assertion below was changed and not repeated after it.
  - `mainOptional` always false (all readers ask for `main` again): all 8 `na` cases fail, the 2 `eu` cases pass.
  - Only `loadDbEnv` asks for `main` again: 5 of the 8 `na` cases fail. `databaseUrl`, `openTenantPool` and the tenant's read still pass, because they do not call `loadDbEnv`: they use `platformUrlOf` and `tenantUrlOf`, which have their own check of the same rule.
- The case of `openTenantPool('main')` under `na` does not name the class of the error: today it is `UnknownDatabaseError`, with the guard of TS7BS12 it becomes `WrongRegionError`. It asserts that the error is no `DbEnvError`, names `main` and does not name `TENANT_DATABASE_URL`. The exact class is asserted for an id the registry does not have.

Deviations:
- "Never throw for the missing `main`" is proven for `client` and `dispatch`. `admin` and `migrator` go on asking for `main` in a regional deployment, as TS7BS02 decided and env.test.ts pins.
- Two cases more than one per function: the read of a placed tenant, and the missing key.

Skipped: none

Reuse (rule 14): no search, as the brief says. Reused: `regionScratch`, the functions of tools/db/databases.mjs, `passwordsOf`.

UI deferred: none

For docs: ARCHITECTURE section 18 or RUNBOOK "Open the North American region": a regional client project needs `APP_REGION`, `PLATFORM_DATABASE_URL` and `DATABASE_SECRET_KEYS`, and no `TENANT_DATABASE_URL`; its databases are found by their sealed `client` credential; the dispatcher still needs `DISPATCH_TENANT_DATABASE_URL_<ID>` for each. RUNBOOK, log line `db.registry_skipped {"ids":["main"],"role":"client"}`: normal in a regional deployment when a list is read without a region, because it holds no credential of `main`. A missing or wrong `DATABASE_SECRET_KEYS` there shows as `SealError`, "the sealed value cannot be opened".
For HUMAN_TODO: none
For THREAT_MODEL: under `eu`, `tenantDatabaseIds` without a region also lists, and opens the credential of, a database of region `na` when the ring holds its key; TS7BS12 (pool guard) and TS7BS13 (lists by region) close this.
