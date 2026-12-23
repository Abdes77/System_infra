# TS7CS06 · Roles and hosts for a standby

**Needs TS6A, TS6B and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready all`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing).

The names of TS6B below come from its code of TS6BS01 and its briefs `TS6BS02`, `TS6BS04`, `TS6BS05` (autobuild/archive/TS6B/steps/), corrected by TS7CS02b; the merged code wins.

## Outcome

The hosts of TS6B can make an empty database for a standby, Neon can be told to allow logical replication, and `DATABASE_ROLES` knows `erp_replicator` with the attributes a pair needs (Q31.33; design 2.3, 2.13). TS7CS07 joins these into `pnpm db:create --with-standby`.

## Read

- autobuild/steps/TS7C-common.md; docs/design/part-31.md sections 2.3 and 2.13
- packages/db/src/hosts/roles.ts, index.ts, local.ts, postgres.ts, neon.ts, neon-api.ts, regions.ts; packages/db/test/hosts/roles.slow.test.ts (scratch names), neon.slow.test.ts lines 1 to 80
- tools/neon-mock/server.mjs, tools/neon-mock/test/server.slow.test.ts lines 1 to 60; tools/standby/roles.mjs (`ROLE_REQUIREMENTS`, `checkPairRoles`), pg-local.mjs (`startCluster`)

## Owns

- packages/db/src/hosts/**, tools/neon-mock/server.mjs, tools/neon-mock/test/server.slow.test.ts (added cases)
- packages/db/test/hosts/standby-roles.slow.test.ts, packages/db/test/hosts/standby-hosts.slow.test.ts (new); packages/db/test/hosts/roles.test.ts (added cases); docs/DECISIONS.md (new lines at the end)

## Do not change

- what `ensureDatabaseRoles` does for a database without a standby: no new role, no new membership; packages/db/src/create.ts (TS7CS07)

## Interfaces

**Roles.**
- `DATABASE_ROLES` gets the line `erp_replicator`: credential `replicator`, direct, `standbyOnly: true`. A call that does not ask for a standby leaves such a line out (not "skipped": it is not named at all), so `pnpm db:create` alone never makes a role that reads every tenant. The comparison with `tools/db/lib.mjs` in TS6B's test and its "a created database is like `main`" test stay true.
- `ensureStandbyRoles(owner, { database, password })`, run on **both** sides of a pair and built from the pieces of `ensureDatabaseRoles` (one transaction, quoted names, nothing repaired on an unsafe role, the same errors). It gives each side the rights of both: `erp_replicator` `LOGIN REPLICATION BYPASSRLS`, member of `pg_create_subscription`, `pg_read_all_data`, `pg_write_all_data`, `pg_monitor`, `CREATE` on the database; `erp_migrator` member of `pg_signal_backend`.
  Design 2.13 gives each side only its own, but the sides change places at a switch, and the way back would then need rights that no command gives, in the middle of an outage. The cost is small: the role reads every row already, and its credential is held by the operator and the watcher only. `ROLE_REQUIREMENTS` of tools/standby/roles.mjs says what `standby:check` asks for, so a test compares the union. More than that is `role_member` or `role_unsafe`. `password: null` keeps the present one.
- `ensureDatabaseRoles` on a server prepared so must still pass on a second run: `erp_migrator` in `pg_signal_backend` is an allowed extra membership (`mayAlsoBeIn`), not a `role_member` refusal.
- An owner who may not give `REPLICATION`, `BYPASSRLS` or a membership (42501) gets `not_permitted` with the exact attribute; for a standby that is a stop, never a skip.

**Hosts.**
- `CreateInput` gains `purpose: 'primary' | 'standby'` (default `primary`). The name for a standby is `erp-standby-<id>` at Neon and `erp_standby_<id>` locally; ids hold no `-`, and primaries are named `erp-<id>` and `erp_db_<id>`, so the two can never meet. `remove` accepts only the names of its purpose.
- `local` for a standby works on the server of `STANDBY_LOCAL_OWNER_URL` (a superuser's URL, loopback only, from the operator's environment; never needed by an app). A server equal to the primary's (host and port) is `HostError('mismatch')`: a copy on the same server protects nothing.
- `neon`: `NEON_REGIONS` keeps meaning the database regions. New beside it: `NEON_STANDBY_REGIONS = { 'eu-west-2': 'aws-eu-west-2' }` (London, one of the choices of D10) and `neonStandbyRegion(region)`; another name is refused with `HostError('region')`, and so is a region equal to the primary project's. TS7B adds North America's.
  A standby's project is created with logical replication on: it is new and empty, and a switch back needs it. `suspend_timeout_seconds` is `-1`: a suspended standby copies nothing.
- `neon.ts`: `logicalReplication(ref): Promise<boolean>` reads the project's setting; `enableLogicalReplication(ref)` sets it (`PATCH /projects/{id}` with `settings.enable_logical_replication: true`), then waits, bounded, until the endpoint is up again. It cannot be undone and restarts the database once, so nothing but TS7CS07 with `--allow-restart` calls it. Check the field in the
  OpenAPI file of `@neondatabase/api-client` (`npm pack` into the scratch folder, no dependency, no text copied), as TS6BS04 did; what cannot be checked is said in the report under `For HUMAN_TODO:`.
- `tools/neon-mock`: answers `PATCH /projects/{id}` (the setting; a second time the same; `requests` lists it), keeps `settings` in the project, knows `aws-eu-west-2`, and takes an option that puts the databases of one region on a given local server (a private cluster), because a copy between two projects needs two servers with `wal_level = logical`. Loopback only, as everywhere in the stand-in.

## Tests

`standby-roles.slow.test.ts` (one private cluster, where `erp_*` roles may be changed; or scratch names on the shared one): from nothing, compared with `ROLE_REQUIREMENTS` through `checkPairRoles` for the pair and for the pair turned round; a second run with `null` keeps the password (the old one still logs in); a role that had one side's rights is completed; one membership too many; an owner without `REPLICATION` is stopped and nothing is left (transaction); no error text holds a password.
`standby-hosts.slow.test.ts`: `local` on a second cluster, again, removed; the primary's own server refused; a URL that is not loopback refused before any connection; `neon` through the stand-in: the body of the creation, region refusals, the setting read and set, the restart waited for, adopted by name after a stop, `remove` never touches a primary's project. `roles.test.ts`: plain creation does not name `erp_replicator`.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/hosts/standby-roles.slow.test.ts:8 packages/db/test/hosts/standby-hosts.slow.test.ts:10 packages/db/test/hosts/roles.test.ts packages/db/test/hosts/roles.slow.test.ts packages/db/test/hosts/local.slow.test.ts packages/db/test/hosts/neon.slow.test.ts packages/db/test/hosts/create.slow.test.ts packages/db/test/hosts/like-main.slow.test.ts tools/neon-mock/test/server.slow.test.ts` prints ok
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`
- docs/DECISIONS.md has lines `- TS7CS06: ...` for: `erp_replicator` only with a standby, both sides the rights of both (departs from design 2.13), the names of a standby's database, `STANDBY_LOCAL_OWNER_URL`, `NEON_STANDBY_REGIONS`, a standby project with replication on and no suspension

## Out of scope

The stages, credentials and the command line (TS7CS07); a real Neon project. Rule 14: the Neon client exists (`neon-api.ts`); no other search.
