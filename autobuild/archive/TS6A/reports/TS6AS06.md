STATUS: DONE

# TS6AS06 · The tenant transaction calls `hosting.enter`, with the retry

## What was built

- `packages/db/src/tenant-db.ts`: every transaction of `client` and `admin` calls `hosting.enter(tenant, routed database id, write)`:
  - a read does it in its first statement: `select set_config('app.tenant_id', $1, true), hosting.enter($1::uuid, $2, false)`;
  - a write does it in its second statement, beside the shared records lock: `select hosting.enter($1::uuid, $2, true), pg_advisory_xact_lock_shared(...)`. The first statement still arms the limits, and the storage state is still read in the third.
  - The migrator skips the call.
  - The statement count is unchanged (KDB1 passes untouched).
  - Only a failure of the `enter` statement goes through `hostingRefusal`, which turns the `P0001` codes into the four errors; the caller's own SQL raising the same text is not mapped (a test proves this).
  - `inTenantTransaction` now wraps `onDatabase` (the former body, with the 28P01 credential retry kept as it was). On `TenantMovedError` or `TenantNotHostedError` it drops the cached database id while it still names the refused id, reads `tenant_runtime` again, and runs the whole transaction once more only if the id changed; otherwise it throws the refusal. There is no third attempt. `TenantMovingError` and `DatabaseMismatchError` are never retried.
- `packages/db/src/contract.ts`: adds `TenantMovedError` (`TENANT_MOVED`, `tenantId`, `databaseId`, `movedTo`), `TenantMovingError` (`TENANT_MOVING`), `TenantNotHostedError` (`TENANT_NOT_HOSTED`) and `DatabaseMismatchError` (`DATABASE_MISMATCH`, `routedId`, `ownId`). They carry ids only, never a URL. `index.ts` already does `export * from './contract.ts'`, so all four are exported from `@erp/db` with no change to it (a test imports them from `src/index.ts`).
- Frozen contract: `docs/contracts/tenancy.md` §4.1 gets a line after the description of `read`: design 6.1's sentence, adapted to the statement placement. `pnpm contract:record` updated `tools/contract-frozen.json`, and the record line is at the end of `docs/DECISIONS.md` with `review: autobuild/reports/TS6AS06.review.md`.
- Changed frozen files (full paths): `/home/user/System_infra/docs/contracts/tenancy.md` (and its manifest `/home/user/System_infra/tools/contract-frozen.json`). Nothing under `packages/*/test/contract/**` changed.

## Done when

1. `pnpm verify` exits 0: ran it in full. The log ends with `verify: pnpm typecheck ok in 52.6 s`, `pnpm lint ok`, `pnpm check ok in 43.9 s`, `pnpm test ok in 677.3 s`, `verify: ok in 677.4 s`, `exit=0`.
2. Narrowest runs:
   - `pnpm test packages/db/test/hosting packages/db/test/tenant packages/db/test/registry packages/db/test/tx-limit.test.ts packages/db/test/write-path`: `Test Files 22 passed (22)`, `Tests 211 passed (211)`.
   - `git diff --stat packages/db/test/hosting/round-trips.test.ts packages/db/test/contract`: empty (round-trips.test.ts and the contract tests are unchanged; KDB1 passes).
   - `pnpm test:contract packages/db/test/contract`: `Test Files 7 passed (7)`, `Tests 1501 passed (1501)`.
   - Wall time of the new files, from `.tmp/verify/vitest.json` of the verify run: `retry.test.ts 0.63 s`, `transaction.test.ts 0.63 s` (the whole hosting folder runs in about 3 s).
3. `node autobuild/steps/ts6a-checks.mjs contract TS6AS06`: `ts6a-checks contract: ok`, exit 0.
4. Ran in the background, as the brief asks:
   - `pnpm test:split packages/db/test`: `Test Files 84 passed (84)`, `Tests 2614 passed (2614)`, exit 0.
   - `pnpm kpi:k1 --gate`: `K1: 0 leaks (1504 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`, exit 0.
   - I did not run `pnpm kpi:k4 --gate` or the whole `pnpm test:split`; the gate runs them.

### Tests added

- `packages/db/test/hosting/transaction.test.ts` uses a tenant of the test target whose rows are set with `hosting.set_state` as the migrator, for that tenant only. `tenant_runtime` lookups are counted through a module mock of platform-api.ts. It proves:
  - the errors are exported with their codes;
  - the lazy `active` row appears at the first app-role write, and not at reads or migrator writes;
  - `hosting: 4.` `read_only`: reads pass, and `commitChange` rejects with `TenantMovingError` with no lookup;
  - `hosting: 3.` `incoming` and `restored`: reads and writes reject with `TenantNotHostedError` after one lookup;
  - `moved` with an unchanged route gives `TenantMovedError` with `movedTo`, after one lookup;
  - the caller's function (`read` fn, the change's `authorize` and `apply`) never runs in any refusal;
  - the migrator passes in every state;
  - a `P0001 TENANT_MOVED` raised by the caller's own SQL is not mapped.
- The same file's `hosting: 2.` case covers `DatabaseMismatchError`:
  - It uses its own platform and tenant databases, both copied from the scratch template (own id `main`), with a registry row and a tenant on `x_<run>`.
  - The copy also holds a `moved` row for the tenant. Had any hosting row been read, the error would be `TENANT_MOVED` and retried.
  - For `client` and `admin`, `tenantDbFor(id, role, env).read` and the write reject with `DatabaseMismatchError` (routed `x_<run>`, own `main`), with exactly the one initial lookup and no retry.
  - Both copies are dropped in `afterAll`.
- `packages/db/test/hosting/retry.test.ts` runs on target `multi`, with every title prefixed `hosting: 1.` except the last two cases:
  - A tenant on `main` writes a row. Then `set_state(tenant, 'moved', 'b')` runs in `erp_multi_a` and `platform.tenants.database_id` becomes `'b'`.
  - The next write and read, as client and admin (both pairings), reach `erp_multi_b` with exactly one lookup and see only `b`'s outbox row. The function runs once per transaction.
  - Without the platform update, the `TenantMovedError` is thrown after one lookup and the function never runs.
  - Also covered: `restored` on main is found on `b` once routed; a refusal on the new database is thrown with no third attempt.

## Deviations

- Each of the four error classes also carries the tenant id and the refusing database id (`DatabaseMismatchError`: `routedId`, `ownId`). The brief names only `movedTo` and the two ids of the mismatch; the extra ids help TS6AS07's log line. Recorded in `docs/DECISIONS.md`.
- In the mismatch case the copied tenant database is named with the role-prefixed `<ROLE>_TENANT_DATABASE_URL_X_<RUN>` for each app role, not the plain `TENANT_DATABASE_URL_X_<RUN>`. The plain form would carry one role's user for both roles. Recorded in `docs/DECISIONS.md`.
- The cached database id is dropped only while it still names the refused id, then `tenant_runtime` is read. With a single caller this is exactly the brief's "dropped and read again"; with concurrent callers, an entry another caller already refreshed is kept. Recorded in `docs/DECISIONS.md`.
- `packages/db/src/index.ts` needed no edit: `export * from './contract.ts'` already exports the classes.
- `autobuild/state.json` appears modified in the working tree; this step did not touch it. `autobuild/kpi.json` was rewritten by `pnpm kpi:k1 --gate`.

## Rule 14 / 15

Nothing generic was implemented: this is platform-specific tenant routing and isolation, so no search was made. Reuse:
- `createScratch`, `dropScratch`, `envFor` and `platformUrlFor` from `packages/db/test/registry/scratch.ts`, which wrap `createFromScratchTemplate`;
- `multiEnv` and `createMultiTenant` from `packages/db/test/multi.ts`;
- the existing pool and 28P01 retry path of tenant-db.ts.

No duplicate was written.

## UI deferred

None (no screen in this step).

## Skipped

None. Nothing needs an account; `pnpm kpi:k4 --gate` and the whole `pnpm test:split` are left to the gate, as the brief says.
