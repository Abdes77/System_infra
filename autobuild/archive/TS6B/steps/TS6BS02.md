# TS6BS02 · The host interface, the local host and the `postgres` host

**Built before track TS6A is merged.** This branch is current `main` without TS6A's code. Import nothing
that is not on this branch (no `registry.ts`, `seal.ts`, `url-scrub.ts`), and change none of TS6A's files:
`packages/db/src/{index,contract,env,migrate,tenant-db,snapshot,storage,testing,platform-api}.ts`, the root
`package.json`, `.env.example`, `tools/db/**`, `tools/accept/**`, `packages/i18n/locales/**` and the rest
of the list in `autobuild/steps/ts6b-checks.mjs` (`early` fails otherwise). Reading and importing those
files as they are now is fine. `docs/DECISIONS.md` gets new lines at its end only. One exception, tried and free
of merge conflicts: `packages/db/test/write-path/exports.test.ts` lists the files of `packages/db/src` that open connections
and the package's entry points; add this step's own lines there, each with a comment, and change no other line.

## Outcome

`packages/db/src/hosts/` can make and remove an empty database at two kinds of host behind one interface: `local`
(a database on the local server, for tests and development) and `postgres` (a database an operator made by hand, whose owner
URL is given, the Canadian case). TS6BS05 adds `neon` to the same interface; TS6BS10 (`pnpm db:create`) uses it.

## Read

- packages/db/src/snapshot-fake.ts lines 1 to 60 and the functions that connect as the superuser and create or drop a
  database (the pattern to follow: refusal of a hosted environment, checked and quoted names, options instead of a URL)
- packages/db/src/local-superuser.ts; packages/db/src/env.ts (`loadDbEnv`, `commandEnv`); packages/db/src/migrate.ts (`assertDirectUrl`, `connect`, `quoteIdent`)
- packages/db/test/snapshot-fake.test.ts (its first 80 lines: test style)

## Owns

- packages/db/src/hosts/index.ts, packages/db/src/hosts/local.ts, packages/db/src/hosts/postgres.ts (new)
- packages/db/test/hosts/{local,postgres}.test.ts and {local,postgres}.slow.test.ts (new); docs/DECISIONS.md (new lines at the end)
- packages/db/test/write-path/exports.test.ts: the added lines `'hosts/local.ts'` and `'hosts/postgres.ts'` in the list of files that open a connection

## Interfaces (`packages/db/src/hosts/index.ts`)

```ts
export type HostKind = 'local' | 'postgres';          // TS6BS05 adds 'neon'
export type ProviderRef = Record<string, string>;     // ids and names only, never a URL or a password
export interface CreateInput { id: string; kind: 'shared' | 'dedicated'; region: string; providerRef: ProviderRef;
  /** Stores a reference the moment the host has answered, before anything else can fail. */
  saveRef(ref: ProviderRef): Promise<void> }
export interface HostDatabase { ownerUrl: string; poolerHost: string | null; providerRef: ProviderRef }
export interface HostAdapter { readonly host: HostKind;
  checkRegion(region: string): void;                  // throws before anything is made
  create(input: CreateInput): Promise<HostDatabase>;  // safe to repeat: what exists is used
  remove(input: { id: string; providerRef: ProviderRef }): Promise<void> }   // gone already is done
export class HostError extends Error { code: 'config' | 'region' | 'name' | 'owner_url' | 'not_empty' | 'mismatch'
  | 'not_removable' | 'failed'; status?: number; sqlstate?: string }
export interface HostOptions { env?: Env; ownerUrl?: string }
export function hostFor(host: HostKind, options?: HostOptions): HostAdapter;
export const DATABASE_ID: RegExp;                     // ^[a-z][a-z0-9_]{0,30}$ (the rule of `pnpm db:databases`)
```

The interface is named `HostAdapter`, not `DatabaseHost` as design 4.2 writes: TS6A's `contract.ts` uses `DatabaseHost` for the
host's name. Say so in docs/DECISIONS.md.

- **local**: `create database "erp_db_<id>" owner erp_migrator template template0` when missing (`template0`, because a
  copy of `template1` fails while anyone is connected to it), as `LOCAL_SUPERUSER`, on the server of
  `loadDbEnv('migrator', commandEnv(undefined, env)).platformUrl`. `config` when `APP_ENV` is `production` or that host is not
  `localhost`, `127.0.0.1` or `::1`. `ownerUrl` is the superuser's URL of the new database, `poolerHost` null, `providerRef`
  `{ database }`. A database of that name owned by another role is `mismatch`. `remove` runs `drop database if exists … with (force)`
  and only for `erp_db_<id>`. Any region.
- **postgres**: takes `options.ownerUrl`; `create` checks it: `postgres(ql)://`, a user, a host, a database name, no pooler
  (`assertDirectUrl`), and `sslmode=verify-full` unless the host is loopback (with `require` the installed driver connects to any certificate, so the
  owner's password could go to another server; RDS's own authority is given to Node with `NODE_EXTRA_CA_CERTS`), and no other query parameter; else `owner_url`
  with a sentence that says which rule, never the value. It connects and reads: the server is PostgreSQL 16 or later; at the
  first run (empty `providerRef`) the database holds no table, view, function or schema of its own (`not_empty`). It stores
  `providerRef` `{ host, port, database }`; at a later run the URL must name the same three (`mismatch`) and the emptiness check
  is left out. `remove` always throws `not_removable`: "remove the database at its host, then run the command again with …"
  is TS6BS10's text. Any region.

- Roles belong to the local server, not to one database, and every test of the run connects with them: never
  create, alter or drop an `erp_*` role on it. Tests that make roles use scratch names (below).
- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table", as track T11A did), so
  `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a
  fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- Every id is checked against `DATABASE_ID` before it reaches a name, and every name is quoted.
- SQL errors become `HostError('failed')` with the SQLSTATE.

## Tests

Ordinary (`local.test.ts`, `postgres.test.ts`): every refusal that needs no database (ids, environment, URL rules). Slow: `local.slow.test.ts`: create, create again (same database, nothing lost), the owner is `erp_migrator`, `saveRef` called once per
run before `create` resolves, remove, remove again, a bad id, a production environment, a hosted migrator URL (no connection
is tried), a database of that name with another owner. `postgres.slow.test.ts`: against a scratch database made with the local
superuser: accepted when empty; `not_empty` with one table; the second run with the stored reference and a filled database;
another database under the same id (`mismatch`); each URL rule, with `JSON.stringify` and the stack of the error holding
neither the password nor the URL; `remove` refused. Ids are `ts6b<hex>`; drop every database in `afterAll`.

## Done when

- `pnpm verify` exits 0: one full run to its end (it can take 12 to 23 minutes: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs early` prints ok
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/local.test.ts:3 packages/db/test/hosts/local.slow.test.ts:5 packages/db/test/hosts/postgres.test.ts:7 packages/db/test/hosts/postgres.slow.test.ts:5` prints ok
- docs/DECISIONS.md has lines `- TS6BS02: …` for the interface name, `template0` and `verify-full` (stricter than design 2.10, which names no TLS rule)

## Out of scope

Roles (TS6BS01), Neon and the region map (TS6BS05), the registry row, credentials and migrations (TS6BS10). No export from
`packages/db/src/index.ts`. Rule 14: platform-specific glue, no search.
