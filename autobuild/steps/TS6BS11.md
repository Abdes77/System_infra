# TS6BS11 · The command `pnpm db:create`

**Where this step stands.** Track TS6A is merged into this branch (`node autobuild/steps/ts6b-checks.mjs ready` prints ok); its files, names and signatures below were read in this checkout on 23 December 2026.
Tracks T11F (Neon's stand-in, archive runs) and TS7A (the standby) are not merged: read nothing of them and build nothing that needs them. Where the code differs from this brief all the same, the code wins and the difference goes under "Deviations".

## Outcome

An operator creates, resumes and removes a tenant database with one command, and it takes under 60 seconds with `local` (Q30.28, first half of KDB4; the Neon stand-in's half is TS6BS05a's).

## Read

- tools/db/databases.mjs lines 85 to 185 (`parseDatabasesArgs`) and from `main` to the end: the pattern to follow, and `readStdin` to import; tools/db/databases.test.ts lines 1 to 120
- packages/db/src/create.ts (its exports and header), packages/db/src/hosts/index.ts (`HostError`, `HOST_NOT_BUILT`); packages/db/test/hosts/support.ts (TS6BS10)

## Owns

- tools/db/create.mjs, tools/db/create.test.ts, tools/db/create.slow.test.ts (new); package.json: the script `"db:create": "tsx tools/db/create.mjs"`; docs/DECISIONS.md (new lines at the end)

## Interfaces

```
pnpm db:create --id <id> --kind dedicated|shared --region <region> --host neon|postgres|local [--owner-url-stdin] [--note <text>] [--target <t>]
pnpm db:create --remove <id> --confirm <id> [--target <t>]
```

- It runs with `tsx`, as the other commands that load `@erp/db` files do (plain `node` refuses their syntax).
- `main(argv, { stdin, stdout, stderr }, env): Promise<number>` like `databases.mjs`; `--target` as there, with the variables of `registryEnv` (TS6BS07). Exit 0, or 1 with one line `db:create: …`.
- `--host neon` is parsed and shown in the usage, and today refused by `createDatabase` with `HOST_NOT_BUILT` before anything is written: the command has no list of hosts of its own, so TS6BS05a needs no change of the parser.
- `--owner-url-stdin` belongs to `--host postgres` only and is needed there unless the run resumes after the credentials were stored; the URL is read from standard input, never from an argument. A URL among the arguments is refused with a fixed sentence that does not repeat it (the rule of `parseDatabasesArgs`). An unknown, repeated or missing option is refused with the usage (`parseArgs` takes the last of a repeated one: count them); `--remove` takes no other option but `--confirm` and `--target`.
- Output: one line per stage (`<id>: registered`, `<id>: empty database at <host>`, `<id>: roles ready`, `<id>: credentials stored`, `<id>: migrated`, `<id>: roles checked`, `<id>: active in <seconds> s`); a line per skipped optional role: "role erp_backup was not made: this owner may not grant BYPASSRLS; the nightly copy needs it (docs/RUNBOOK.md)" or, on the local server, "… does not exist here";
  after `active`: "it takes no new tenant yet: jobs, the feed's expiry and the nightly copy reach it only with track TS6C (docs/RUNBOOK.md, \"Create a dedicated database\"); then: pnpm db:databases set --id <id> --accepts-new true"; for `dedicated` also: "place no tenant on it before that" (placement does not read `accepts_new` for a dedicated database);
  `<id> is active already`; after a failure "run the same command again to continue". Removing prints what was removed, and for `postgres` that the database itself is to be removed at its host.
- Nothing asks for a confirmation on the terminal; the command never deletes on creation, also not after a failure.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- A case with `--target multi` writes into `erp_multi_platform`, which the commands of the gate read as well. Its ids are `ts6b_<unix seconds>_<hex>`; the file deletes their rows (`database_versions`, `database_credentials`, `databases`) in `afterAll`, and when it starts those of that form older than an hour, so a killed run holds nothing back. Several files have such a case and each has a key ring of its own, so another file's row would not open: such a case holds the advisory lock `ts6b:multi` (`withAdvisoryLock` of migrate.ts, on a connection to `erp_multi_platform`) from before its first row until its rows are gone; it waits for the lock in a `beforeAll` hook, so no case waits and no case gets more time for it.

## Tests (in process)

`create.test.ts`: every parsing rule, the refusals that need no database, and one case named "neon is refused until its host is joined" (TS6BS05a replaces that one). `create.slow.test.ts`, on a scratch platform database: `local` from nothing to `active`, then again (`is active already`), then `retired` through `setDatabase` and removed; `postgres` with the URL of a scratch database on standard input, and resumed without it;
a missing key; the wall time of a creation with `local` under 60 s, printed as `KDB4 local <s>`; `accepts_new` false and the printed line; one creation with `--target multi` and the key in the caller's environment only; all captured output and error text of every case searched for the passwords, URLs and keys used.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests tools/db/create.test.ts:9 tools/db/create.slow.test.ts:7` prints ok
- `pnpm db:create` without options prints the usage and exits 1; the report quotes the KDB4 time of `local`

## Out of scope

Any change to the stages (TS6BS10; a defect there is repaired only if a test of this step shows it, and named in the report), the Neon stand-in (TS6BS05a), documents (TS6BS16). Nothing is run against a hosted database.
