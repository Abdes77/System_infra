# TS6BS04 · The Neon stand-in also creates projects with a database

**Needs track T11F in main and main merged into this branch.** If `node autobuild/steps/ts6b-checks.mjs ready-t11f` fails, stop: write
`STATUS: BLOCKED` with that one reason and change nothing. T11F brought `tools/neon-mock/server.mjs` and changed `packages/server-admin/src/restore/neon.ts`
and `source.ts`; the names below were read on its branch before it was merged. Where the merged code differs, the code wins and the difference goes under "Deviations".

**Track TS6A may still be missing** (`node autobuild/steps/ts6b-checks.mjs ready` tells). While it is, import nothing of it (no `registry.ts`, `seal.ts`, `url-scrub.ts`) and
change none of its files: `packages/db/src/{index,contract,env,migrate,tenant-db,snapshot,storage,testing,platform-api}.ts`, the root `package.json`, `.env.example`,
`tools/db/**`, `tools/accept/**`, `packages/i18n/locales/**` and the rest of the list in `autobuild/steps/ts6b-checks.mjs` (`early` fails otherwise). `docs/DECISIONS.md` gets new lines at its end only. In
`packages/db/test/write-path/exports.test.ts` add this step's own lines, each with a comment, and change no other line.

## Outcome

Track T11F brought `tools/neon-mock/server.mjs`: Neon's calls for the **branches** of a project, all in memory. This step extends that one file with the calls that **create and delete a project** and keeps a local database behind each project made that way, so `packages/db/src/hosts/neon.ts`
(TS6BS05) and `pnpm db:create --host neon` (TS6BS11) are proven without an account. There is one stand-in for both: everything T11F's callers use works as before, and track TS6E, which restores from a branch of a created project, finds both sets of calls in one server.

## Read

- tools/neon-mock/server.mjs (whole); packages/server-admin/test/lifecycle/neon-mock.d.ts; how its callers use it: packages/server-admin/test/lifecycle/branch.test.ts lines 55 to 140, packages/server/test/isolation/lifecycle.test.ts around `startNeonMock`
- tools/dev/lib.mjs lines 1 to 26 (`PORTS`); tools/db/lib.mjs (`psql`, `literal`, `superuser`)
- packages/server-admin/test/restore/fixtures/neon/*.json (Neon's shapes as recorded)

## Owns

- tools/neon-mock/server.mjs, tools/neon-mock/test/server.slow.test.ts (new), packages/server-admin/test/lifecycle/neon-mock.d.ts (added members only)
- tools/dev/lib.mjs: `neonMock: 12113` in `PORTS` and its name in the comment above; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/server-admin/test/lifecycle/*.test.ts, packages/server/test/isolation/lifecycle.test.ts, packages/server-admin/src/**: they prove that T11F's half still works

## Interfaces

**Kept exactly**: the exports `DEFAULT_PORT` (12113), `API_PATH`, `localAdminHost`, `startNeonMock`; the options `port` (default `DEFAULT_PORT`), `endpointHost`, `readyAfter` (default 2, counted on reads of the **branch**); the answer `{ url, apiUrl, port, endpointHost, close() }`, where `apiUrl` is what
`NEON_API_URL` is set to; the control routes `/_mock/branches`, `/_mock/config`, `/_mock/calls`, `/_mock/reset`; the command line; and that a project id nobody created exists on first use with a ready branch `main` and a retention of 86400. A process that never creates a project never starts `psql`:
load tools/db/lib.mjs with a dynamic import of that fixed path at the first `POST /projects`.

**Added** options: `apiKey` (given: any other key is 401; not given: any key passes, as today), `maxHistorySeconds` (default 2592000). Added members of the answer: `projects()`, `requests` (method, path and body of every Neon call, never a header), `fail(status, times)` (the next Neon calls answer that status; 423 is Neon's "locked"), `hideProjects(times)`. Added calls:

| Call | Answer |
| --- | --- |
| `POST /projects` with `{ "project": { name, region_id, pg_version, history_retention_seconds, default_endpoint_settings: { suspend_timeout_seconds }, branch: { database_name, role_name } } }` | 201 `{ project, branch, endpoints: [e], roles, databases, operations, connection_uris: [{ connection_uri, connection_parameters: { database, password, role, host, pooler_host } }] }`; 400 for a `region_id` Neon does not have (such as `aws-ca-central-1`), a `pg_version` other than 14 to 18, a suspend value outside -1, 0, 60 to 604800, or a history outside 0 to 2592000 or over `maxHistorySeconds` |
| `GET /projects?search=<text>&limit=<1..400>&cursor=` | 200 `{ projects: [...], pagination: { cursor }, unavailable_project_ids? }`: the created projects whose name or id contains the text; after `hideProjects(times)` the next answers leave them out and name them in `unavailable_project_ids`, as Neon does when its own timeout strikes |
| `GET /projects/{id}` of a created project | 200 `{ project }` in full; 404 once it was deleted (a deleted id never comes back to life) |
| `GET /projects/{id}/endpoints` | 200 `{ endpoints }` |
| `GET /projects/{id}/connection_uri?database_name=&role_name=&pooled=` | 200 `{ uri }`; 404 for a name that is not the project's |
| `DELETE /projects/{id}` | 200 `{ project }` and the database is dropped; 404 afterwards |

A created `project` has `id` (`<word>-<word>-<8 digits>`), `name`, `region_id`, `pg_version`, `history_retention_seconds`, `default_endpoint_settings`, `created_at`, `updated_at`. Its branch `main` starts `init` and becomes `ready` by T11F's own rule (`readyAfter` reads of the branch), its one `read_write` endpoint is `active` from then on. Names are kept but not
unique, as at Neon. All branch calls work on a created project too; a branch still answers the shared local host and gets no database of its own (TS6E decides that). The shapes were read in the OpenAPI file of `@neondatabase/api-client` 2.7.3 (`npm pack` it into your scratch folder if a detail is unclear; do not add it as a dependency and copy no text from it).

The database behind a created project is `erp_neon_<unix seconds>_<hex>`, made with `psql` of tools/db/lib.mjs (`template template0`, owner `erp_migrator`). The answers name **that** database, role `local_superuser` with its local password, and `endpointHost` for both `host` and `pooler_host`, without a port (the port stands in the URIs only): a stand-in has one local
server, so its roles are the local ones. `connection_uri` accepts the requested names as well as these. `close()` and `/_mock/reset` drop the databases this server made; the first creation drops leftovers of the prefix older than an hour.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- The test file creates databases, so it is a `*.slow.test.ts` file (docs/HOWTO.md, "Add a dated table"); run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs it and fails when it did not run.
- The stand-in prints and keeps no `Authorization` header.

## Tests (`server.slow.test.ts`)

Each row of the table; the database of each project reachable with the answered URI (`select 1`); a given `apiKey` refuses another key, none given accepts any; `readyAfter` on a created project; `fail`, `hideProjects`, the history limits; delete drops the database and the id stays 404; two projects of one name both found by `search`; paging; a branch made, read and deleted on a
created project; an id nobody created still behaves as T11F left it and starts no `psql`; loopback only; `close()` leaves no database.

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready-t11f` and `… early` print ok
- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`
- `node autobuild/steps/ts6b-checks.mjs tests tools/neon-mock/test/server.slow.test.ts:16 packages/server-admin/test/lifecycle/branch.test.ts packages/server/test/isolation/lifecycle.test.ts` prints ok, the last two unchanged
- after the tests `psql` lists no database `erp_neon_…` of this run, and no server is left running
- docs/DECISIONS.md has the line `- TS6BS04: one Neon stand-in for branches (T11F) and projects (TS6B), T11F's file extended; it answers three calls beyond design 2.10 (list projects, endpoints, connection URI) because a stopped creation must find its project and its owner URL again`

## Review

This step has no reviewer of its own: the reviewer of TS6BS06 reads it.

## Out of scope

The adapter (TS6BS05), a database per branch (TS6E), `dev:stack`. Rule 14: the stand-in exists; no search.
