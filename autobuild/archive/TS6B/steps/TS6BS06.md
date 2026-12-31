# TS6BS06 · The registry's writes in `@erp/db`, joined to roles and hosts

**Where this step stands.** Track TS6A is merged into this branch (`node autobuild/steps/ts6b-checks.mjs ready` prints ok); its files, names and signatures below were read in this checkout on 23 December 2026.
Tracks T11F (Neon's stand-in, archive runs) and TS7A (the standby) are not merged: read nothing of them and build nothing that needs them. Where the code differs from this brief all the same, the code wins and the difference goes under "Deviations".

## Outcome

The host code of TS6BS01 and TS6BS02 was written without the registry. Now the seams are closed: one type for a host's name, one rule for scrubbing URLs, and the owner's writes to the registry (a row, a state, a sealed credential) live in `@erp/db`,
where `packages/db/src/create.ts` (TS6BS10) can call them; today they sit in `tools/db/databases.mjs`, which a package may not import. `pnpm db:databases` behaves as before, with one refusal more, which answers finding **TS6A-F1** of autobuild/FINDINGS.md: a database is opened
(`--state active`, `--accepts-new true`) only when its stored `client` and `admin` credentials log in as safe roles. Until now nothing checked `erp_client` on a database that only a sealed credential names: the start-up check `assertSafeDbRole` reads the environment's URLs.

**The flag of target `multi`, first of all.** In a container whose `erp_multi_a` and `erp_multi_b` were made after migration 1120, five tests of TS6A fail, in plain `pnpm test` as in split mode (hosting/retry.test.ts 2, hosting/attempts.test.ts 1, registry/sealed-path.test.ts 2), so `pnpm verify` cannot pass. They count rows of `tenant.outbox` and `tenant.audit_log`; 1120 sets the flag `logs` to `v2` on an empty database,
and the global setup puts it back to `LOGS_TEST_FLAG` (default `legacy`) for the databases of `test` and `split` only (`setTestLogsFlag`), not for those of `multi`. Repair the cause in `tools/db/global-setup.mjs`: after the migration of target `multi`, its two tenant databases get the run's flag in the same way (`setLogsFlagOf`). With the flag at `legacy` all 169 tests of the two folders passed on 23 December 2026. No test is changed and no limit raised.
If a merge brought the repair already, say so and change nothing.

## Read

- packages/db/src/url-scrub.ts, packages/db/src/role-safety.ts (`assertSafeDbRoleAt`), packages/db/src/contract.ts lines 676 to 695 (`DatabaseKind`, `DatabaseHost`, `DatabaseState`), packages/db/src/seal.ts (exports)
- tools/db/databases.mjs (whole); tools/db/databases.test.ts lines 1 to 108 and 430 to 540; packages/db/test/registry/no-leak.test.ts lines 1 to 150; packages/db/test/registry/scratch.ts; packages/db/src/migrate.ts (`connect`, `readDatabaseIdentity`)
- packages/db/src/hosts/index.ts, local.ts, postgres.ts, roles.ts; packages/db/test/hosts/local.test.ts; packages/db/test/write-path/exports.test.ts lines 270 to 330

## Owns

- tools/db/global-setup.mjs (the flag of target `multi` only), tools/db/global-setup.test.ts (an added case); packages/db/src/registry-write.ts (new), tools/db/databases.mjs, packages/db/src/hosts/** (types, scrubbing and the `neon` case only)
- packages/db/test/hosts/** (new: index.test.ts, registry-write.slow.test.ts); packages/db/test/write-path/exports.test.ts (the line `'registry-write.ts'`); docs/DECISIONS.md (new lines at the end)

## Do not change

- tools/db/databases.test.ts, packages/db/test/registry/**, packages/db/test/hosting/**: they prove that the command did not change. No migration.

## Interfaces

`packages/db/src/registry-write.ts`, owner code, not exported from `index.ts` (its header says so, as `dated-parts.ts` does); moved from `tools/db/databases.mjs` with their behaviour and sentences:

```ts
export class DatabasesError extends Error {}
export function addDatabase(sql, args: { id; kind; region; host; note? }): Promise<string>;
export function requireMigrated(sql, id, vars: Env, keys: RingKey[], secrets?: string[]): Promise<void>;
export function setDatabase(sql, args, ctx?: { vars: Env; keys: RingKey[]; secrets: string[] }): Promise<void>;
export function setCredential(sql, ref: { id; role }, url: string, keys: RingKey[]): Promise<string>;   // the key id
export function listDatabaseRows(sql); export function resealCredentials(sql, keys);
/** New: the opened credential; null without a row; `DatabasesError` naming id and role when it does not open or no key is set. */
export function openCredential(sql, ref: { id; role }, keys: RingKey[]): Promise<string | null>;
/** New (TS6A-F1): the stored `client` and `admin` credentials of `id` log in as safe roles. */
export function requireSafeRoles(sql, id, keys: RingKey[], secrets?: string[]): Promise<void>;
```

- The private `migratorUrl` uses `openCredential`; its sentences stay letter for letter (the frozen tests compare them). `sql` may be a transaction too (TS6BS10 stores all credentials in one).
- `requireSafeRoles` runs in `setDatabase` right after `requireMigrated`, on the same two occasions. A role without a stored credential is not looked at: no process reaches the database through the registry with it, and the environment's own URLs are the start-up check's. (So the frozen case that opens a database with only a `migrator` credential passes.)
  Refusals: `the <role> credential of <id> logs in as a role that is not safe (<reason>)` and `the <role> credential of <id> could not be checked`.
- `tools/db/databases.mjs` keeps the command line (parsing, `readStdin`, `checkCredentialUrl`, the two `format…` functions, printing) and re-exports the moved names, so its tests and TS6BS11 import them as before.
- In `hosts/`: `HostKind` is `DatabaseHost` of `contract.ts` (keep the name as an alias), `CreateInput.kind` is `Exclude<DatabaseKind, 'restore'>`; `DATABASE_ID` is the one id rule and `databases.mjs` uses it; any own replacement of URLs or passwords in `hosts/**` becomes `scrubUrlError` or `scrubUrlText`.
- **The seam for Neon.** `hostFor('neon')` throws `HostError('config', HOST_NOT_BUILT)` with the exported fixed sentence `HOST_NOT_BUILT` = 'the host "neon" is not part of this build yet; make the database at Neon by hand and use the host "postgres"'. TS6BS05 replaces that one `case`; nothing else in this track asks which hosts exist but `create.ts` (TS6BS10).

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- `createScratch(prefix)` of packages/db/test/registry/scratch.ts gives a file a platform database of its own that is also its tenant database `main`; `envFor(name)` gives its variables, `dropScratch(name)` drops it. It accepts only prefixes `erp_ts6a_<letters>_`: take one of your own (such as `erp_ts6a_regwrite_`) and do not change the helper.

## Tests

`index.test.ts` (ordinary): `hostFor` answers the adapters `local` and `postgres`, `neon` is refused with that sentence. `registry-write.slow.test.ts`: on a scratch database whose own id was set to the row's id, `set --state active` and `--accepts-new true` pass with safe `client` and `admin` credentials; are refused, the row unchanged,
with a `client` credential whose URL logs in as `erp_migrator` (stored with `setCredential`, which does not look at the user), with one whose password is wrong, and with one sealed under another key; `openCredential` for a present, a missing and an unopenable row; no URL or password in any message.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/index.test.ts:2 packages/db/test/hosts/registry-write.slow.test.ts:6 tools/db/databases.test.ts packages/db/test/registry/no-leak.test.ts packages/db/test/registry/registry.test.ts packages/db/test/hosts/roles.test.ts packages/db/test/hosts/roles.slow.test.ts packages/db/test/hosts/local.test.ts packages/db/test/hosts/local.slow.test.ts packages/db/test/hosts/postgres.test.ts packages/db/test/hosts/postgres.slow.test.ts packages/db/test/hosting/retry.test.ts packages/db/test/hosting/attempts.test.ts packages/db/test/registry/sealed-path.test.ts` prints ok
- `git grep -n "insert into platform.database_credentials" packages/db/src tools` names `registry-write.ts` and the test files only
- docs/DECISIONS.md has a line `- TS6BS06: …` for the flag of target `multi`, and one that TS6A-F1 is answered by this gate and by stage 6 of `pnpm db:create`; that the start-up check still reads the environment only, and that the hourly isolation check and `pnpm isolation:probe` watch a registry database after it was opened

## Out of scope

Any other new behaviour; targets, versions, creation (TS6BS07 to TS6BS11); the Neon adapter (TS6BS05). Rule 14: no search.

## For the reviewer

Moved code must be moved, not rewritten; no second copy of a rule; no credential in an error; nothing new exported from `@erp/db`. Can a database still be opened with an unsafe or unreachable `client` credential?
