# TS7BS02 · review

One minor problem found and fixed; no behavioural change was needed.

## Found and changed

1. Minor (documentation of an interface): the contract at the head of `packages/db/src/queue.ts`, which later steps read instead of the
   brief, still said `dispatchConfigured` is true only with `DISPATCH_TENANT_DATABASE_URL`. It now names the regional case too. Comment only, so no test.

## The two questions of the brief

- Can a process with a wrong or missing `APP_REGION` serve another region's tenants?
  - A value that is no self-serving region (`ca`, `xx`, `constructor`): no. The refusal stage runs before host resolution and before every route on both APIs;
    the hosted functions and the local servers use the same two apps. A portal request from a foreign origin or with too large a body is refused by an earlier
    stage with that stage's own status, as for the other unfit settings; nothing is served.
  - A fit but wrong value (missing or `eu` on the North American project, `na` on the EU's): yes, still possible after this step. No code compares a tenant's
    region yet; that is TS7BS03 (host guard) and TS7BS12 (pool guard). The builder's report says so as well.
  - The job worker and the staff API do not refuse an unfit value. For the staff API that is the brief; for the worker it is open: with a misspelt value it works on
    whatever dispatch URLs it was given. Not changed here (outside the step).
- Does any path still need `main` in a regional deployment?
  - Role check, ping, health, readiness facts, `tenantDatabaseIds`, `dispatchDatabaseIds`, the worker and the drain: no. They go through the ids that exist.
  - `openQueue` without an id still means `main` and fails with a named error there, as the brief asks. The worker, the drain and the readiness facts always pass an id.
  - In production `/api/health/ready` still reports the job queue as missing when no dispatch URL is set, so a deployment with a platform URL only is healthy
    but not ready until it names a `DISPATCH_TENANT_DATABASE_URL_<ID>`. That is today's rule for the EU too; later registry steps should keep it in mind.

## Checked by reading

- `loadDbEnv`, `platformUrlOf` and `tenantUrlOf` agree in every branch; `admin` and `migrator` keep the requirement; with `APP_REGION` unset, empty or `eu` the errors are the old ones.
- `process.env` is not scanned on the request path: `commandEnv` scans names only in a regional process without any platform URL.
- The `commandEnv` deviation is right: without it a regional worker with only `_NA1` would have got the local `main`.
- No log line, error or answer repeats the value of `APP_REGION` or a URL.
- `REGIONS` against migration 3110, and the agree test's logic. I did not repeat the builder's by-hand changes of each side.
- The staff API's refusal is proven through `staffSettingsRefusal()`, not through a request to the staff app; `packages/server-admin/src/app.ts` asks only that function.
- Existing cases of `env-urls.test.ts` are unchanged; no frozen contract file changed; no file was copied from elsewhere; no second implementation of something the repository has.

## Run

- Each test command of "Done when", alone, after the change: agree 2 passed, env 12, env-urls 3, migrate/env 10, setting 24; all exit 0.
- `packages/server/test/tenant-domain`, `packages/server/test/health`, `packages/db/test/role-safety`, `packages/db/test/write-path/exports.test.ts`: 215 passed, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The full `pnpm verify` was not run (the brief leaves it to the gate).
