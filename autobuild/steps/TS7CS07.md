# TS7CS07 · `pnpm db:create ... --with-standby`

**Needs TS6A, TS6B and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready all`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing).

The names of TS6B below come from its briefs `TS6BS10` and `TS6BS11` (autobuild/archive/TS6B/steps/), corrected by TS7CS02b; the merged code wins.

## Outcome

One command gives a tenant database its standby, whether the database is new or already serves: an empty database at the standby's host, the roles on both sides, the migrations, the sealed credentials and the first copy. It can be stopped after any stage and started again with the same `--id` (Q31.33; design 2.13).

## Read

- autobuild/steps/TS7C-common.md; packages/db/src/create.ts, tools/db/create.mjs, tools/db/create.test.ts lines 1 to 60, packages/db/test/hosts/create.slow.test.ts lines 1 to 100
- packages/db/src/hosts/roles.ts and index.ts (TS7CS06), standby-registry.ts (TS7CS03), registry-write.ts (TS6B), migrate.ts (`standbyOnly`, TS7CS05a); tools/standby/registry.mjs, roles.mjs (`checkStandbyLogins`, TS7CS04), setup.mjs (`standbyInit`), config.mjs (the environment's maps)

## Owns

- packages/db/src/create-standby.ts, packages/db/test/hosts/standby.slow.test.ts, tools/db/create-standby.test.ts (new); packages/db/src/create.ts (`removeDatabase`, shared helpers only), tools/db/create.mjs; packages/db/test/hosts/remove.slow.test.ts (added case); packages/db/test/write-path/exports.test.ts (own line); docs/DECISIONS.md (new lines at the end)

## Interfaces

```
pnpm db:create --id <id> [--kind ... --region ... --host ...] --with-standby --standby-host neon|postgres|local --standby-region <r> [--allow-restart] [--owner-url-stdin] [--target <t>]
```

- A new id: TS6B's creation to `active` first, then the standby. An id that is `active` or `draining` already: the standby only, and `--kind`, `--region`, `--host` may be left out. The options of the standby without `--with-standby` are refused, and the reverse.
- `--owner-url-stdin` with `--with-standby`: up to two lines, `primary=<url>` and `standby=<url>`, each needed for a host `postgres` whose stage still needs its owner. A URL among the arguments is refused as today.
- `createStandby({ id, host, region, allowRestart, env, ownerUrls }, deps: { init, checkLogins, replicatorUrls, hostFor?, onStage?, log? })` in `create-standby.ts`. The package may not import `tools/`, so `tools/db/create.mjs` passes in `standbyInit` and `checkStandbyLogins` for the pair, and the replicator URLs of the environment's maps. The run holds the lock of TS6B's creation for this id.
- Refused without a trace, before anything is made: `platform` and an id the environment names ("its standby comes from STANDBY_URLS"); no `DATABASE_SECRET_KEYS`; a standby row in state `streaming`, `copying`, `disabled` or `switched` (the first answers "has its standby already", exit 0); a region the host refuses; at Neon, a primary project whose logical replication is off, without `--allow-restart`
  ("Neon restarts the database once and the setting cannot be undone: run again with --allow-restart at a quiet hour").
- Stages, each safe to repeat, the row of `platform.database_standbys` in state `preparing` until the copy starts:
  0. **The password of `erp_replicator` belongs to the server, not to the pair.** Before the role is touched on either server: does another pair use the same host and port (the environment's maps, the opened registry and standby credentials)? Then its password, once it has logged in, is reused for this pair and the role's password is not changed; a server without the role gets it made with that pair's password, so that the pair's own URLs are right; when the role exists and none of them logs in, stop and name that pair. A new password would break the running copy of the other databases there. TS6B's rule of one server per database does not catch it on loopback.
  1. `registered`: the row with host and region (a `retired` row is taken up again and starts from nothing; a `preparing` one must have the same host and region).
  2. `primary`: at Neon `enableLogicalReplication` with the flag; `ensureStandbyRoles` there; then `show wal_level` must be `logical`, else a stop that says what to set at the host; the credential `replicator` sealed in `platform.database_credentials`.
  3. `host`: the empty database, `provider_ref` saved at once.
  4. `roles`: `ensureDatabaseRoles` and `ensureStandbyRoles` there; one server per database, as TS6B checks it.
  5. `credentials`: `migrator`, `replicator`, `client`, `admin`, `dispatch` and `backup` where the primary has them, sealed in `platform.standby_credentials`, in one transaction. A stored credential that opens keeps its password.
  6. `migrated`: `migrate({ databaseId: id, standbyOnly: true })`.
  7. `safe`: while the standby is still open: a login with the sealed `client` and `admin` URLs, `assertSafeDbRoleAt` for both, and `readDatabaseIdentity` answers this id. A wrong password, pooler host or database name would otherwise show only after a switch, with every tenant down.
  8. `streaming`: state `copying`, then `deps.init(id)`, which closes the standby and ends with `streaming`.
- **Loopback.** TS6B's rule stands: on a loopback server the roles exist and their passwords are the local ones; no password of the four shared roles is ever set. `erp_replicator` is not one of them: on a **private** cluster rule 0 decides; the shared local server never comes this far, because its `wal_level` is `replica`. Check `wal_level` there before any role is touched.
- `removeDatabase` refuses while the id has a standby row that is not `retired`, naming `pnpm standby:cleanup --registry --retire`.
- Output: one line per stage in the style of TS6B's, at the end the line `pnpm standby:status --registry` to look at it and "the watcher needs DATABASE_SECRET_KEYS and --registry (docs/RUNBOOK.md)".

## Tests

`standby.slow.test.ts`, two private clusters (A the primaries' server with a platform database, B the standbys'; TS6B's host `local` connects as `LOCAL_SUPERUSER`, which the test makes on each cluster): host `local` from a new id to `streaming`, rows of a tenant arrive; the same command again; a standby for a database that serves already; stopped after each of the eight stages by a throwing `onStage` and started again: one row, one credential per role, one database;
**a second pair on the same two servers: the first still streams afterwards, by a row written after the second was made, and its stored replicator credentials still log in**; a pooler host that is wrong stops at `safe`; two runs at once; every refusal leaves nothing; a cluster with `wal_level = replica` stops before a role; `retired` taken up again; host `neon` for both sides through the stand-in with its regions on A and B: refused without `--allow-restart`, then done, the setting switched once; host `postgres` with both owner URLs on standard input; no password, URL or key in any output or thrown error.
`create-standby.test.ts` (ordinary): every parsing rule and refusal that needs no database.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/hosts/standby.slow.test.ts:16 tools/db/create-standby.test.ts:8 tools/db/create.test.ts tools/db/create.slow.test.ts packages/db/test/hosts/create.slow.test.ts packages/db/test/hosts/remove.slow.test.ts` prints ok
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`, and the wall time of one creation with its standby on the local hosts
- docs/DECISIONS.md has lines `- TS7CS07: ...` for: a standby for a database that serves already, the two lines on standard input, `wal_level` checked before a role, the replicator's password shared by the pairs of one server, the stage `safe`, `removeDatabase` and a standby

## Out of scope

`main` and the platform database (their standby is TS7A's, by `STANDBY_*`), any hosted resource, documents (TS7CS14). Rule 14: no search.
