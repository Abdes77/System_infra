# TS6ES06a · The database of a restored copy: made, closed to every app role, removed

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

`packages/db/src/restored-copy.ts` makes a database for one copy, shuts it for every role of the app before a row can be in
it, and removes it from any state it can be left in (Q30.82, Q30.85; design 2.25 step 2, 2.27).

```ts
export function makeCopyDatabase(o: { copyId; host: HostKind; region: string; env?; ownerUrl?; onRegistered?(): Promise<void> },
  deps?): Promise<string>;                                    // the id is copyDatabaseId(copyId) of @erp/db
export function closeToApps(databaseId: string, tenantId: string, env?): Promise<void>;
export function removeCopyDatabase(databaseId: string, env?, deps?): Promise<{ hostRemoved: boolean }>;
```

- **Made** by `createDatabase` of track TS6B, which takes kinds `shared` and `dedicated` today: `restore` is added to it and
  to the host adapters (compute sleeps after 300 s as for `dedicated`; on Neon the smallest history the API takes, since a
  copy has no past to keep). `onRegistered` runs at its `onStage('registered')`: the caller saves the id there. `pnpm
  db:create --kind restore` stays refused: only this track's command makes one. `accepts_new` is false. Safe to repeat with
  the same id, as `createDatabase` is. Without `DATABASE_SECRET_KEYS`, or `NEON_API_KEY` for host `neon`, it refuses
  (`no_secret_keys`, `no_host_key`) before anything exists; `assertCanMakeCopy(host, env)` is exported so that the run asks
  before it opens a branch.
- **Closed**, three locks, each safe to repeat:
  1. `revoke connect on database … from public` and from every role of `DATABASE_ROLES` but `erp_migrator`;
  2. every credential of the database but the migrator's is deleted from `platform.database_credentials`, so the app finds
     no URL (`UnknownDatabaseError`);
  3. `hosting.set_state(tenant, 'restored', null)`, so `hosting.enter` refuses the tenant whatever connects.
- **Removed**: only a row of kind `restore` whose id has the form `copy_<12 hex>`. The row becomes `retired`, then
  `removeDatabase` of track TS6B drops it at the host. That function refuses a database it cannot reach or that does not
  say its own id, so it is **extended here, for kind `restore` with an id of this form only** (every other kind keeps each
  of its refusals):

| Left after | Stored | What proves that it is ours | Then |
| --- | --- | --- | --- |
| `registered` | nothing | nothing exists | clean the rows |
| `host`, `roles` | `provider_ref`, no migrator credential | no row can have been loaded; the adapter's own name check: Neon project `erp-<id>`, local `erp_db_<id>` | the adapter's `remove`, clean the rows |
| `credentials`, `migrated` and later | the migrator's credential | as today: the database says this id; before `migrated` it says none and has no schema `tenant`: the name check | as today |
| gone at the host | either | the host itself answers "no such project" (404) or "no such database" (`3D000`) for exactly this one | clean the rows |

  Unreachable for any other reason stays a refusal, tried again by the daily `expire`. A `postgres` host cannot drop it, so
  the rows are emptied first: the tenant is read from the copy's own `hosting.tenants` row (the read of TS6B's
  `removeDatabase`), `emptyTenant` of copy/clean.ts empties it, and `hostRemoved` is false. `emptyTenant` protects live
  tenants: it gains exactly one accepted case, a row `restored` in a database of kind `restore` that no
  `platform.tenants` row routes to.

## Read

- docs/design/part-30.md 2.10, 2.25, 2.27; packages/db/src/copy-id.ts
- packages/db/src/create.ts (with `removeDatabase`), hosts/{index,local,neon,postgres,roles}.ts, registry-write.ts,
  copy/clean.ts; packages/db/migrations/tenant/3001_hosting.sql
- packages/db/test/hosts/{create,remove}.slow.test.ts, packages/db/test/copy/clean.test.ts, tools/neon-mock/server.mjs (header)

## Owns

- packages/db/src/restored-copy.ts; packages/db/src/create.ts and hosts/* (the kind, `removeDatabase`);
  packages/db/src/copy/clean.ts (the one case); packages/db/test/write-path/exports.test.ts (own lines)
- packages/db/test/restored-copy/{database.slow.test.ts,kit.ts} (new); added cases in packages/db/test/copy/clean.test.ts

## Do not change

- Existing cases of packages/db/test/copy/** and packages/db/test/hosts/**, frozen files, applied migrations

## Done when

- `node autobuild/steps/ts6e-checks.mjs tests packages/db/test/restored-copy/database.slow.test.ts:16
  packages/db/test/copy/clean.test.ts packages/db/test/hosts/create.slow.test.ts packages/db/test/hosts/remove.slow.test.ts`
  prints ok:
  - host `local` and the Neon stand-in; made twice, one database; missing keys leave nothing
  - each lock alone keeps `erp_client`, `erp_admin` and `erp_dispatch` out: no connection, no URL, `TENANT_NOT_HOSTED`
  - removed after a stop at every stage of `createDatabase`, on both hosts; twice; when gone at the host; on host
    `postgres` (emptied, `hostRemoved` false); refused for another kind, another id form, a project of another name and an
    unreachable host
  - `emptyTenant` still refuses a `restored` row in a database of another kind, and a kind `restore` database that a tenant
    is routed to
- `node autobuild/steps/ts6e-checks.mjs leftovers` prints ok
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Rows of the past (TS6ES06b), states of a copy (TS6ES07), when it is removed (TS6ES09). Rule 14: no search.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A new test file that creates or migrates a database, or copies one, is named `*.slow.test.ts`, so `pnpm verify` stays
  under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>` (without the variable vitest leaves it out without a
  word). The gate runs every named file and fails when one did not run. A case there may take up to 60 s; share one copy
  or database per file where no case changes it. The report has one line `Slow files: <file> <seconds> s` per slow file.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.

- `erp_*` roles belong to the local server and every test uses them: never create, alter or drop one, never set a password.

## For the reviewer

Can the new way of removing drop a database that is not a copy's, or be reached for another kind? What do `migrate --all`,
`db:versions`, the online steps and `assertSafeDbRole` do with this database while it lives (`active`, kind `restore`)?
