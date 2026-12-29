# TS6AS08 · Operator command `pnpm db:databases`

## Outcome

An operator registers a tenant database and stores its credentials sealed without a URL ever
appearing in a shell history, a log or an answer. `tools/db/databases.mjs`, script
`"db:databases": "tsx tools/db/databases.mjs"` in package.json, runs as the migrator against the
environment's platform database (or `--target <t>`, as `pnpm db:storage`), with the commands of
design part 30, 2.11:

- `list`: one line per registry row (id, kind, host, region, state, accepting, max tenants, max
  bytes, which roles have a credential: role names only), retired rows included and marked;
- `add --id <id> --kind <kind> --region <region> --host <host> [--note <text>]`: state
  **`preparing`**, **`accepts_new` false** (design 2.11 said `active`; docs/DECISIONS.md, TS6A
  plan, review round 2); an id is lower-case `[a-z][a-z0-9_]{0,30}` (it must map to a
  `TENANT_DATABASE_URL_<ID>` name);
- `set --id <id> [--accepts-new true|false] [--state <state>] [--max-tenants <n>] [--max-bytes <n>]
  [--host <host>] [--provider-ref <json object>]`: `updated_at` set; `DATABASE_IN_USE` from the
  guard of TS6AS02 is reported as a plain sentence. `--state active` (the gated transition out of
  `preparing`) and `--accepts-new true` refuse (exit 1, one sentence) unless that database, reached as the migrator (environment URL,
  else its sealed `migrator` credential), has `hosting.settings.database_id` equal to the id and no
  pending tenant migration of this build (`readDatabaseIdentity` of migrate.ts, TS6AS05a): TS6A
  never migrates a database known only by its credential, so the operator migrates it with its
  environment URL first (`--all` comes with TS6B);
- `set-credential --id <id> --role <role>`: the URL is read from standard input only (never an
  argument; an argument that looks like a URL is refused), checked to be a `postgres(ql)://` URL
  whose user is `erp_<role>`, sealed with `sealSecret(url, credentialAad(id, role),
  loadSecretKeys(env))` and upserted into `platform.database_credentials` with the key id;
- `reseal`: re-encrypts every credential with the first key of `DATABASE_SECRET_KEYS` (opens with
  any key of the list), in one transaction, and prints how many rows it changed per key id.

The functions live in a module the command and tests import (TS6B's `db:create` will reuse them).
Errors exit 1 with one line naming what was wrong; no output, log line or error ever holds a URL,
a user name with its password, a password, a sealed value or a key. Reuse the URL scrubbing
module that TS6AS04a shared (no third copy) and the command shape of `tools/db/storage.mjs`
(`parseArgs`, relative imports of packages/db/src, `--target`, exported pure parts tested
directly). Builder rule 14 of autobuild/RULES.md: argument parsing is `node:util` `parseArgs`;
no package and no search beyond that.

## Read

- docs/design/part-30.md 2.2, 2.11, 9 (KDB10)
- tools/db/storage.mjs, tools/db/storage.test.ts (the shape to follow)
- packages/db/src/seal.ts (TS6AS03), packages/db/src/registry.ts and its scrubbing module (TS6AS04a), packages/db/src/env.ts, packages/db/src/migrate.ts `connect`, `readDatabaseIdentity` (TS6AS05a)
- packages/db/src/testing.ts `createFromScratchTemplate`; packages/server-admin/test/staff-roles/scratch.ts

## Owns

- tools/db/databases.mjs (new), package.json (the one script line)
- tools/db/databases.test.ts (new; the folder's convention, not tools/db/test/), packages/db/test/registry/no-leak.test.ts (new)
- docs/DECISIONS.md: a line for each choice the brief left open

## Do not change

- packages/db/src/seal.ts and its test (TS6AS03), packages/db/test/contract/**, packages/db/migrations/**

## Interfaces

- Consumes `platform.databases`, `platform.database_credentials` (TS6AS01), the guard (TS6AS02),
  seal.ts, registry.ts. TS6AS09 registers `b` on target `multi` with these functions; TS6AS13
  documents the command in docs/HOWTO.md.

## Tests (fast; no sleeps)

Each test file uses **one** platform database of its own, copied from the scratch template in
`beforeAll` and dropped in `afterAll`, never the shared test platform database, because `add`,
`set` and `reseal` change registry rows other files read. Keys and passwords are built at run time
(`randomBytes`; the marker password is a random string); `ts6a-checks nosecret` accepts in a
committed URL only the local passwords (`erp_<role>_local`, `local_superuser_pw`) and
placeholders (`<…>`, `${…}`, `***`, `password`, `pass`, `secret`, `pw`, `x…`, `marker…`). Keep
the files fast (`pnpm verify` is near its limit): the parser, the refusals and the functions are
called **in-process**; databases.test.ts spawns a child process (`tsx tools/db/databases.mjs …`)
at most once per command, and no-leak.test.ts runs every command in-process (its exported
`main(argv, { stdin, stdout, stderr })` with stdout, stderr and `console` captured) and spawns at
most **one** child process in the whole file; an unreachable host is `127.0.0.1:1` with
`connect_timeout` of 2 s. Report each file's wall time.

- databases.test.ts: the argument parser (every command, every refusal: unknown command or
  option, bad id, bad kind, state, host, number, JSON, a URL given as an argument); `add`, `set`,
  `list`, `set-credential` (from standard input), `reseal` after a key rotation (old values open
  with the new first key afterwards, the key id column changes, rows sealed already with the first
  key are left alone or counted as such); `DATABASE_IN_USE` reported plainly; `add` leaves
  state `preparing` and `accepts_new` false, and the placement trigger never places a tenant
  there; `set --accepts-new true` and `--state active` refused for a database
  without its own id or with a pending tenant migration (a scratch tenant database whose
  `hosting.settings` row is removed or names another id), accepted once it matches.
- no-leak.test.ts (KDB10): runs every command and calls `databaseUrl`, `openTenantPool`,
  `listDatabases`, `loadSecretKeys`, `openSecret` with a credential whose password is the marker,
  in successful and failing cases (wrong key, removed key, bad URL on standard input, unreachable
  host, wrong password giving `28P01`), and fails if the marker, the URL or a key appears in
  stdout, stderr, any thrown message or stack, or any line written to `console`. Title prefix
  `hosting: 8.` for the case of a sealed value that does not open.

## Done when

- `pnpm verify` exits 0
- `pnpm test tools/db/databases.test.ts packages/db/test/registry` passes (the narrowest run; the gate runs `pnpm verify`)
- `pnpm db:databases list --target test` exits 0 and prints `main` (no URL)
- `node autobuild/steps/ts6a-checks.mjs nosecret` exits 0

## Out of scope

Creating databases at a host and `--all` migrations (TS6B); a staff page (TS6B, deferred UI).

## Review (independent, Opus at high)

Plant a leak (for example print the URL in one error path), confirm `no-leak.test.ts` fails, and
revert it; say in the report that you did. Check: no path prints or throws a URL, password, sealed value or key (read every `console` and
`throw` of the diff); the URL comes from standard input only; the user of the URL must match the
role; `reseal` is all-or-nothing; tests never touch the shared databases' registry. A duplicate
of existing code is a MUST finding (sealing, scrubbing and the command shape exist already).
