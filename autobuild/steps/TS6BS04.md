# TS6BS04 · The stand-in for Neon's API

**Built before track TS6A is merged.** This branch is current `main` without TS6A's code. Import nothing
that is not on this branch (no `registry.ts`, `seal.ts`, `url-scrub.ts`), and change none of TS6A's files:
`packages/db/src/{index,contract,env,migrate,tenant-db,snapshot,storage,testing,platform-api}.ts`, the root
`package.json`, `.env.example`, `tools/db/**`, `tools/accept/**`, `packages/i18n/locales/**` and the rest
of the list in `autobuild/steps/ts6b-checks.mjs` (`early` fails otherwise). Reading and importing those
files as they are now is fine. `docs/DECISIONS.md` gets new lines at its end only. One exception, tried and free
of merge conflicts: `packages/db/test/write-path/exports.test.ts` lists the files of `packages/db/src` that open connections
and the package's entry points; add this step's own lines there, each with a comment, and change no other line.

## Outcome

`tools/neon-mock/server.mjs` answers the calls of Neon's API v2 that the Neon host needs, with Neon's shapes, and keeps a local
database behind each project, so `packages/db/src/hosts/neon.ts` (TS6BS05) and `pnpm db:create --host neon` (TS6BS11) are proven without
an account. Track TS6E adds branches to it later. Tests start it themselves; `pnpm dev:stack` does not.

## Read

- tools/idp-mock/server.mjs (the pattern: options, the returned object, the command line part) and tools/idp-mock/test/server.test.ts
- tools/dev/lib.mjs lines 1 to 26 (`PORTS`); tools/db/lib.mjs (`psql`, `literal`, `superuser`)
- packages/server-admin/test/restore/fixtures/neon/*.json (Neon's shapes as recorded)

## Owns

- tools/neon-mock/server.mjs, tools/neon-mock/test/server.slow.test.ts (new)
- tools/dev/lib.mjs: `neonMock: 12113` in `PORTS` and its name in the comment above; docs/DECISIONS.md (new lines at the end)

## Interfaces

`export const DEFAULT_PORT = 12113`, `DEFAULT_API_KEY = 'neon-mock-key'` and
`startNeonMock({ port = 0, apiKey = DEFAULT_API_KEY, readyAfter = 1, maxHistorySeconds = 2592000 }): Promise<{ url, port, apiKey, projects(), fail(status, times), hideProjects(times), requests, close() }>`.
`url` is `http://127.0.0.1:<port>/api/v2` (the value of `NEON_API_URL`); it listens on 127.0.0.1 only. Command line:
`node tools/neon-mock/server.mjs [--port 12113]`. Calls, each with `Authorization: Bearer <apiKey>` (else 401
`{ "code": "", "message": "…" }`):

| Call | Answer |
| --- | --- |
| `POST /projects` with `{ "project": { name, region_id, pg_version, history_retention_seconds, default_endpoint_settings: { suspend_timeout_seconds }, branch: { database_name, role_name } } }` | 201 `{ project, branch, endpoints: [e], roles, databases, operations, connection_uris: [{ connection_uri, connection_parameters: { database, password, role, host, pooler_host } }] }`; 400 for a `region_id` Neon does not have (such as `aws-ca-central-1`), a `pg_version` other than 14 to 18, a suspend value outside -1, 0, 60 to 604800, or a history outside 0 to 2592000 or over `maxHistorySeconds` |
| `GET /projects?search=<text>&limit=<1..400>&cursor=` | 200 `{ projects: [...], pagination: { cursor }, unavailable_project_ids? }`: projects whose name or id contains the text; after `hideProjects(times)` the next answers leave the projects out and name them in `unavailable_project_ids`, as Neon does when its own timeout strikes |
| `GET /projects/{id}` | 200 `{ project }`, 404 |
| `GET /projects/{id}/endpoints`, `GET /projects/{id}/endpoints/{endpoint_id}` | 200 `{ endpoints }`, `{ endpoint }`; `current_state` is `init` for the first `readyAfter` reads, then `active` |
| `GET /projects/{id}/connection_uri?database_name=&role_name=&pooled=` | 200 `{ uri }`; 404 for a name that is not the project's |
| `DELETE /projects/{id}` | 200 `{ project }` and the database is dropped; 404 afterwards |

`project` has `id` (Neon's form `<word>-<word>-<8 digits>`), `name`, `region_id`, `pg_version`, `history_retention_seconds`, `default_endpoint_settings`,
`created_at`, `updated_at`; `branch` `id` `br-…`, `project_id`, `name`, `current_state`, `default: true`; an endpoint `id` `ep-…`, `host`,
`project_id`, `branch_id`, `region_id`, `type: 'read_write'`, `current_state`. Names are kept but not unique, as at Neon. The shapes were read in
the OpenAPI file of `@neondatabase/api-client` 2.7.3 (`npm pack` it into your scratch folder if a detail is unclear: the npm
registry is reachable; do not add it as a dependency and copy no text from it).

The database behind a project is `erp_neon_<unix seconds>_<hex>`, made with `psql` of tools/db/lib.mjs (`template template0`,
owner `erp_migrator`). The answers name **that** database, role `local_superuser` with its local password, and `localhost` for
both `host` and `pooler_host`, without a port (the port stands in `connection_uri` only; the shared host rule refuses a colon): a stand-in has one local server, so its roles are the
local ones. `connection_uri` accepts the requested names as well as these. `fail(status, times)` makes the next calls answer that
status (423 is Neon's "locked"). `requests` is the list of method, path and body, never the header. `close()` drops the databases
it made; a start drops leftovers of the prefix older than an hour.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table", as track T11A did), so
  `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a
  fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

## Tests (`server.slow.test.ts`)

Each row of the table, both project databases reachable with the answered URI (`select 1`), refused key, `readyAfter`, `fail`, `hideProjects`, the history limits, delete
drops the database, two projects of one name both found by `search`, paging, loopback only, `close()` leaves no database.

## Done when

- `pnpm verify` exits 0: one full run to its end (it can take 12 to 23 minutes: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`
- `node autobuild/steps/ts6b-checks.mjs early` prints ok
- `node autobuild/steps/ts6b-checks.mjs tests tools/neon-mock/test/server.slow.test.ts:14` prints ok
- after the tests `psql` lists no database `erp_neon_…` of this run, and no server is left running
- docs/DECISIONS.md has the line `- TS6BS04: the stand-in answers three calls beyond design 2.10 (list projects, endpoints, connection URI) because a stopped creation must find its project and its owner URL again; branches come with TS6E`

## Review

This step has no reviewer of its own: the reviewer of TS6BS06 reads it.

## Out of scope

The adapter (TS6BS05), branches (TS6E), `dev:stack`. Rule 14: one short search of npm for a maintained Neon API mock; none is expected.
