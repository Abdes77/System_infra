# TS6CS06 · The touch: a dedicated database notes that it was written to (needs TS6A in main)

## Outcome

After a committed write on a dedicated database the platform knows within a second that it is in use, at a
cost of one small platform call a minute per process and database, and never at the cost of the write.

1. Platform migration `3020_database_activity.sql`: `platform_api.database_touch(p_database_id text) returns
   void`: `update platform.databases set touched_at = now() where id = p_database_id and kind = 'dedicated'`,
   nothing else (not `updated_at`). Definer; `EXECUTE` for `erp_client` and `erp_admin`, never `erp_dispatch`.
2. `platformApi().database_touch(databaseId): Promise<void>`.
3. After `inTenantTransaction` committed in mode `read write`, on the database it really ran on (also after TS6A's
   one retry on another database), for every role:
   - the kind is `dedicated`. `knownDatabaseKind` answers without a platform call; when no list of the role has
     named the id, the list is read once in the background (`listDatabases`, cached). A shared database never
     gets a touch and never another list read, since a kind never changes;
   - at most once per 60 s per process and database (keyed by platform URL and id), one call in flight at a
     time. A call is given up after 5 s and then counts as failed; a failed call logs `db.touch_failed` (database id and
     error code only) and counts for 5 s only, so a later write tries again;
   - not awaited: the caller has its result first; no unhandled rejection. The portal's sign-in start and verify open a write transaction for
     every well-formed request and roll it back when there is nobody (TS6A's second head): a known address touches, an unknown one does
     not, so nothing of the touch may show in the answer or before it.
   The timers use a clock a test can set (`setTouchClock`, as `setRegistryClock`).
4. **It must really be sent.** The API runs as functions that freeze after the answer. `packages/server/src/auth/after-answer.ts`
   holds the lookup of the platform's `waitUntil`. Move that lookup to `packages/db/src/keep-alive.ts` (`keepAlive(promise)`, exported from
   `@erp/db`), let `after-answer.ts` use it with unchanged behaviour, and hand the touch to it. For one-shot commands
   `endTenantPools()` waits for a touch in flight (5 s at most), so `pnpm jobs:rebuild` does not lose its own.
5. Two exports for the worker (TS6CS09a, TS6CS09b): `withoutTouch(databaseId, fn)` (an `AsyncLocalStorage` kept on `globalThis` like the storage
   scopes of tenant-db.ts): commits inside `fn` on **that** database cause no touch, a commit on another one still does; and `touchDatabase(databaseId): Promise<void>`: one touch now, past the 60 s.

The 60 s limit has a price TS6CS09a must pay for: a write may follow a touch without one of its own.

## Read

- autobuild/steps/TS6C-common.md (all of it); docs/design/part-30.md 2.15 (first bullet) and 3.4
- packages/db/src/tenant-db.ts: `inTenantTransaction`, `routedTransaction`, `onDatabase` (only these two know the database the transaction really ran on), `runWriteTransaction`, `endTenantPools`, `storageScopes`
- packages/db/src/registry.ts: `listDatabases`, `knownDatabaseKind`, `setRegistryClock`
- packages/server/src/auth/after-answer.ts and packages/server/test/auth/signin-reset-timing.test.ts
- packages/db/migrations/platform/3000_database_registry.sql (a definer function of the registry with its grants)
- docs/HOWTO.md "How to add a definer function", "How to change a frozen contract"

## Owns

- the migration, the wiring of the common file section 1, packages/db/src/{touch,keep-alive}.ts (new), their calls in tenant-db.ts, their exports and lines in packages/db/test/write-path/exports.test.ts; packages/server/src/auth/after-answer.ts (the lookup only)
- packages/db/test/registry/touch.test.ts (new); one case in packages/server/test/isolation/registry-worker.test.ts
- docs/contracts/tenancy.md §3, one row `database_touch(database_id text)`, with its record line

## Do not change

- packages/db/test/hosting/round-trips.test.ts (KDB1: no statement is added to a tenant transaction), packages/db/test/contract/**, applied migrations, signin-reset-timing.test.ts, packages/server/test/portal/**

## Tests

On target `multi` the row `b` (kind `shared`, registered by the test setup) is shared by other files: never change its kind. Use a scratch platform database
(packages/server-admin/test/staff-roles/scratch.ts shows how) or a registry seam, and count the calls.

## Tags

- `touch-shared:` a write on a shared database calls nothing · `touch-read:` a read calls nothing
- `touch-once:` two writes within 60 s call once · `touch-after-60:` one more after 60 s
- `touch-failed:` the write succeeds, `db.touch_failed` holds no URL, the next write after 5 s tries again
- `touch-hangs:` a call that never answers is given up after 5 s and later touches are sent
- `touch-rollback:` a write that rolled back calls nothing · `touch-not-waited:` the write resolves while the call hangs
- `touch-wait-until:` with a request context the promise is handed to its `waitUntil`; without one nothing changes
- `touch-without:` inside `withoutTouch` no call for its database, one for another database; `touchDatabase` calls although one was sent a second ago
- `s6c-2:` as `erp_client` and `erp_admin`, on a shared, a restore and an unknown id no row changes; on a dedicated one `touched_at` and nothing else

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS06`, `migrations TS6CS06` and `contract TS6CS06` pass
- `pnpm db:migrate` twice, `pnpm db:migrate --target multi` and `--target split` exit 0
- `pnpm test:contract packages/db/test/contract` passes
- the report has the lines of the common file, `K1 run:` (its section 1) and `Verify: exit 0` among them

The gate also runs `pnpm kpi:k1 --gate` and `pnpm kpi:k4 --gate`.

## Out of scope

- Reading `touched_at` (TS6CS09a, TS6CS11).

## For the reviewer

- A new function the client role may call, and a change in the path of every tenant write.
- Can the touch delay, fail or reorder a write, or hold connections of the platform pool (4 per process) under load?
