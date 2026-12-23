# TS7CS03 · Sealed standby credentials and the pairs from the registry

**Needs TS6A and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready early`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing). Track TS6B is not here yet: import nothing of it (`registry-write.ts`, `migrate-targets.ts`, `versions.ts`, `create.ts`, `hosts/`), and change none of the files it is moving or rewriting: `tools/db/databases.mjs`, `packages/db/src/migrate.ts`, `.github/**`, `tools/checks/ci-workflow.mjs`. The names below were read on 23 December 2026 in the finished code of TS6A (1d8fa6c3a) and TS7A (3e2d258fb).

## Outcome

The standby of a registry database is a row of `platform.database_standbys` with its sealed credentials, and `tools/standby/registry.mjs` turns those rows into the pairs the engine of TS7A works with, beside the environment's pairs (Q31.30, Q31.31; design 2.13).
A value sealed for a standby does not open as a registry credential, nor the other way round. TS7CS04 puts it behind the commands.

## Read

- autobuild/steps/TS7C-common.md (whole; section 2 is settled)
- packages/db/src/seal.ts (`credentialAad`, `sealSecret`, `openSecret`, `loadSecretKeys`), packages/db/src/schema/platform.ts lines 20 to 90 (`databases`, `databaseCredentials`); tools/db/databases.mjs, only as the pattern and for the tests (`addDatabase`, `setCredential`, `resealCredentials`, `migratorUrl`), packages/db/test/registry/seal.test.ts, scratch.ts
- packages/db/migrations/platform/3105_database_standbys.sql
- tools/standby/config.mjs, secrets.mjs, roles.mjs (`connectDb`, `closeDb`); tools/standby/test/config.test.ts lines 1 to 60, support.ts, pg-local.mjs (`startCluster`, `envOf`)
- docs/HOWTO.md "How to change a frozen contract"; docs/contracts/tenancy.md §1.7

## Owns

- tools/standby/registry.mjs, tools/standby/test/registry.test.ts, tools/standby/test/registry.slow.test.ts, packages/db/test/registry/standby-seal.test.ts, packages/db/src/standby-registry.ts (new)
- packages/db/src/seal.ts, packages/db/src/schema/platform.ts (at the end of the file: TS6B adds a table beside `databases`), packages/db/test/write-path/exports.test.ts (own lines, if it asks for them); tools/standby/config.mjs (only the exports and the option named below)
- docs/contracts/tenancy.md §1.7 with tools/contract-frozen.json; docs/DECISIONS.md (new lines at the end)

## Interfaces

- `seal.ts`: `standbyCredentialAad(databaseId, role)` = `erp-standby-credential:v1:<database id>:<role>`, with the refusals of `credentialAad` (one shared check).
- `packages/db/src/standby-registry.ts` (owner code on a migrator connection, not exported from `index.ts`; its header says so. A file of its own, because TS6B is moving the writes of `tools/db/databases.mjs` into its `registry-write.ts` at the same time): `StandbyRow`; `listStandbyRows(sql)`; `saveStandby(sql, { id, host, region, state?, providerRef?, error? })` (insert or update, `updated_at`); `setStandbyCredential(sql, { id, role }, url, keys)`; `openStandbyCredential(sql, { id, role }, keys)` with the rules of `setCredential` and `resealCredentials` in tools/db/databases.mjs (keys needed, upsert, the key id stored); `openCredentials(sql, id, keys, table)`: every role of one id on either table, opened under that table's additional data, one error naming id and role; `resealStandbyCredentials(sql, keys)` in one transaction. TS7CS02b lets `pnpm db:databases reseal` call it and puts TS6B's `openCredential` in place of the registry half.
- `schema/platform.ts`: `databaseStandbys` and `standbyCredentials`, column for column as 3105, with its checks.
- `registry.mjs`:
  - `CONTROL_PLANE_REGION = 'eu'`, `servingRegion(region)` (section 2, item 3; the header says TS7B replaces both).
  - `loadRegistryConfig(env, { region, disaster = false, purpose = 'use', connect })`: resolves to the shape of `loadStandbyConfig` (`pairs`, `lagLimitSeconds`, `sequenceMargin`, `heartbeatUrl`, `hostingRegion`, `clean`) plus `unprotected: string[]`, `lost: { databaseId, reason }[]` and `platform` (which side was read). `registryPairs({ env, region, … })` is its `pairs`.
  - Pairs: the environment's first (without a region, or when the region is the control plane's), then each registry row of kind `shared` or `dedicated`, state `active` or `draining`, that the environment does not name and whose standby row says `copying`, `streaming` or `disabled`, by id. A `switched` row is a pair only with `purpose: 'rebuild'` (cleanup, rebuild, `--resume` of a switch), for an environment pair (rows `platform`, `main`) also. A pair is `{ name, databaseId, registered: true, state, primaryUrl, standbyUrl, replicatorUrl, sourceUrl }`:
    `primaryUrl` = registry credential `migrator`, `sourceUrl` = registry credential `replicator`, `standbyUrl` and `replicatorUrl` = standby credentials `migrator` and `replicator`. A missing or unreadable one is a `StandbyConfigError` naming id and role; with `disaster: true` that database goes to `lost` with its reason instead, because one bad database must not stop its region's switch. Only the platform's own pair is fatal then. An environment pair gets `databaseId` `platform`, `main` or its id. The checks of `config.mjs` hold over all pairs together: direct URLs, no two pairs on one place, no standby on its primary. Export what is needed from `config.mjs`; copy nothing.
  - `unprotected`: the registry databases of those kinds and states without a usable standby, those the environment names included. One that is `preparing` or `switched` protects nothing.
  - `clean` = the cleaner over the secrets of the environment, every opened URL and its password, and every key of `DATABASE_SECRET_KEYS`.
  - A platform database without the tables of 3000 or 3105, or without rows: the environment's pairs alone. `DATABASE_SECRET_KEYS` is asked for only when a credential must be opened.
- **Which platform database is read.** The pair named `platform`, or `main` when both are one database, has two sides once `STANDBY_URLS` names it. Normally the primary is read. After a switch, before the operator has changed the variables, the primary of the environment is the old one: so both sides' `standby.state` is read and the
  side is taken whose role is `primary`, the later `changed_at` when both say so (the rule `cleanupDecision` of `switch.mjs` uses). Each side has 5 seconds to answer, both asked at once, so no command hangs on a lost region:
  | Primary of the environment | Its standby | Read |
  | --- | --- | --- |
  | answers | answers | the side with role `primary`, the later one of two |
  | answers | silent | the primary, with one warning line; but when its own role is `standby` (an old side): refused, naming the silent side |
  | silent | says `primary` (the switch is done, the variables are still the old ones) | the standby, in every mode, with a line that the variables name the old side |
  | silent | says `standby` | with `disaster: true` the standby's copy (it is fenced, but `erp_migrator` may connect; `standby.state` is never copied); else refused, never a silent fall to a copy |
  | silent | silent | refused |
  With no platform pair there is one side only.
- Tenancy §1.7, appended to the clause: "`erp_admin` holds no privilege on `platform.standby_credentials` and only `SELECT` on `platform.database_standbys` (S7)." Then `pnpm contract:record` and its line in docs/DECISIONS.md (clause, reason, review `autobuild/reports/TS7CS03.review.md`).

## Tests

`standby-seal.test.ts` (ordinary, scratch rows on the shared platform database): a standby value copied into `database_credentials` does not open there and the reverse; another id or role does not open; `saveStandby` twice; `resealStandbyCredentials` with a new first key, and one value that opens with no key stops it with nothing changed; `42501` of `erp_admin` and `erp_client` through these functions' tables. `registry.test.ts` (ordinary, no
database: rows and opener injected): each rule of the pair list, region `eu`, `na` (with a `ca` database), an id the environment names, `_` to `-`, `retired`, `preparing`, `unprotected`, a missing role, two pairs on one place, the cleaner. `registry.slow.test.ts` (two private clusters, platform and `b`): the pairs open and connect; every row of the table above, with a cluster really stopped and the time measured (no command waits longer than about 6 seconds); with
`disaster` a registry database whose credential does not open is in `lost` and the others are pairs; a `switched` row with and without `purpose: 'rebuild'`, registered and of the environment.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/registry/standby-seal.test.ts:8 tools/standby/test/registry.test.ts:12 tools/standby/test/registry.slow.test.ts:9 tools/standby/test/config.test.ts tools/db/databases.test.ts packages/db/test/registry/seal.test.ts` prints ok
- docs/contracts/tenancy.md §1.7 has the sentence; `node tools/checks/frozen.mjs` exits 0 with the record line
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`
- docs/DECISIONS.md has lines `- TS7CS03: ...` for: the environment wins over a registry row of its id, the side table of the platform database, `lost` in a disaster, a `switched` side is no pair, `unprotected`

## Out of scope

The commands (TS7CS04), migrations (TS7CS05a), making a standby (TS7CS07), the swap (TS7CS09b). The reviewer lists `docs/contracts/tenancy.md` by its full path in the review report.
