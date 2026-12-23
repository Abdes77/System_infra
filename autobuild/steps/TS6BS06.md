# TS6BS06 · Join the early host code to the registry of track TS6A

**Needs TS6A in main and main merged into this branch.** If `packages/db/src/registry.ts` is absent, stop:
write `STATUS: BLOCKED` with that one reason and change nothing (`node autobuild/steps/ts6b-checks.mjs ready`
says it). Names below were read on TS6A's branch before it was merged; where the merged code differs, the
code wins and the difference goes under "Deviations".

## Outcome

The code of TS6BS01 to TS6BS05 was written without track TS6A. Now that its registry is here, the seams are closed: one type for a host's
name, one rule for scrubbing URLs, and the owner's writes to the registry (a row, a state, a sealed credential) live in `@erp/db`,
where `packages/db/src/create.ts` (TS6BS10) can call them; today they sit in `tools/db/databases.mjs`, which a package may not import.
`pnpm db:databases` behaves exactly as before. The builder reads the combined early code only as far as these seams need.

## Read

- packages/db/src/registry.ts, seal.ts, url-scrub.ts; packages/db/src/contract.ts (`DatabaseKind`, `DatabaseHost`, `DatabaseState`, `DatabaseEntry`, the errors near them)
- tools/db/databases.mjs (whole), tools/db/databases.test.ts, packages/db/test/registry/no-leak.test.ts (its header); packages/db/src/migrate.ts (`readDatabaseIdentity`, `connect`)
- packages/db/src/hosts/*.ts, packages/db/test/hosts/*.ts, tools/neon-mock/server.mjs; packages/db/test/write-path/exports.test.ts
- autobuild/reports/TS6BS01.md to TS6BS05.md (their "Deviations"); autobuild/steps/TS6BS07.md to TS6BS13.md (to name what no longer fits)

## Owns

- packages/db/src/registry-write.ts (new), tools/db/databases.mjs, packages/db/src/hosts/** (types and scrubbing only), packages/db/test/hosts/**
- packages/db/test/write-path/exports.test.ts (the line `'registry-write.ts'`); docs/DECISIONS.md (new lines at the end)

## Do not change

- tools/db/databases.test.ts, packages/db/test/registry/**: they prove that the command did not change. No migration.

## Interfaces

`packages/db/src/registry-write.ts`, owner code, not exported from `index.ts` (its header says so, as `dated-parts.ts` does); moved from
`tools/db/databases.mjs` with their behaviour and sentences: `DatabasesError`, `addDatabase(sql, { id, kind, region, host, note? })`,
`setDatabase(sql, args, ctx)`, `requireMigrated(sql, id, env, keys, secrets?)`, `setCredential(sql, { id, role }, url, keys)`, `listDatabaseRows(sql)`,
`resealCredentials(sql, keys)`, and new `openCredential(sql, { id, role }, keys): Promise<string | null>` (the sealed row opened with
`credentialAad(id, role)`; null without a row; a value that does not open is a `DatabasesError` naming id and role), used by `requireMigrated`'s own lookup too.
`tools/db/databases.mjs` keeps the command line (parsing, standard input, printing) and re-exports the moved names, so its tests and TS6BS11 import them as before.
In `hosts/`: `HostKind` becomes `DatabaseHost` of `contract.ts` (keep the name `HostKind` as an alias only if several files use it); `CreateInput.kind` uses
`DatabaseKind`; `DATABASE_ID` is the one id rule and `databases.mjs` uses it; any own replacement of URLs or passwords in `hosts/**` becomes `scrubUrlError` or
`scrubUrlText` of `url-scrub.ts`.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table", as track T11A did), so
  `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a
  fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready` prints ok
- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests tools/db/databases.test.ts packages/db/test/registry/no-leak.test.ts packages/db/test/registry/registry.test.ts packages/db/test/hosts/roles.test.ts packages/db/test/hosts/roles.slow.test.ts packages/db/test/hosts/local.test.ts packages/db/test/hosts/local.slow.test.ts packages/db/test/hosts/postgres.test.ts packages/db/test/hosts/postgres.slow.test.ts packages/db/test/hosts/neon.test.ts packages/db/test/hosts/neon.slow.test.ts packages/db/test/hosts/neon-api.test.ts tools/neon-mock/test/server.slow.test.ts` prints ok; the first two are unchanged
- `git grep -n "insert into platform.database_credentials" packages/db/src tools` names `registry-write.ts` only
- the report lists each of these names as found, or with its difference: `listDatabases`, `tenantDatabaseIds` and `configuredDatabaseIds`, `databaseUrl`, `openTenantPool`, `environmentUrl`, `forgetCredential`,
  `loadSecretKeys`, `sealSecret`, `openSecret`, `credentialAad`, `scrubUrlError`, `readDatabaseIdentity`, `assertOneIdPerUrl`, `DatabaseIdentityError`, `multiEnv`, `createScratch`; and has the part `Plan changes needed:` (briefs TS6BS07 to TS6BS13, or `none`)

## Out of scope

New behaviour of any command; targets, versions, creation (TS6BS07 to TS6BS11). Rule 14: no search.

## For the reviewer

Read this step's own diff and, as its only review, the whole of TS6BS04 (`git log --grep '^TS6BS04: '`: tools/neon-mock/**, `PORTS`): its shapes against its brief, loopback only, databases dropped,
honest tests. In tools/neon-mock/server.mjs only this track's additions are to be read; the branch half is track T11F's, reviewed there. TS6BS01, 02, 03 and 05 had their own reviews: read them only where this diff touches them. In this diff: moved code must be moved, not rewritten; no second copy of a rule; no credential in an error; nothing new exported from `@erp/db`.
