# TS6BS05 · The Neon host and the region map

**Where this step stands.** `main` (b97228fce, with TS6A, TS7A, TS10A and T12G) and track T11F are merged into this branch, and TS6BS01, 02, 06, 07 and 08 are built; files, names and signatures below were checked in this checkout at a909c34c5 (23 December 2026). Where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

`hostFor('neon')` makes an empty PostgreSQL 16 database as a Neon project of its own in the right region, finds it again after a stop,
and deletes it, through the shared client of TS6BS03 and proven against the stand-in of TS6BS04. Design 2.10: "`neon` through the Neon API
(create a project in the region's Neon region, PostgreSQL 16, compute suspend after 300 s for `dedicated`, never for `shared`;
`provider_ref` keeps the project, branch and endpoint ids)".

## Read

- packages/db/src/hosts/index.ts, local.ts (TS6BS02 and TS6BS06: the interface, `onConnection`, `checkDatabaseId`, `plainHost`, `LOOPBACK_HOSTS`, the `neon` case that refuses with `HOST_NOT_BUILT` until this step), autobuild/reports/TS6BS02.md "For the later steps"; packages/db/src/hosts/neon-api.ts (TS6BS03)
- tools/neon-mock/server.mjs (T11F's, extended by TS6BS04: its header and exports; `NEON_API_URL` is its `apiUrl`); packages/server-admin/src/restore/neon.ts (`deleteBranch`, `waitReady`: bounded waits, 423)
- packages/server-admin/test/restore/neon.test.ts lines 1 to 110 (a `fetch` that records calls); packages/server-admin/test/live/restore-neon.live.test.ts lines 1 to 45; tools/test/live.mjs

## Owns

- packages/db/src/hosts/neon.ts, packages/db/src/hosts/regions.ts, packages/db/test/hosts/neon.test.ts, packages/db/test/hosts/neon.slow.test.ts, packages/db/test/hosts/regions.test.ts, packages/db/test/live/neon.live.test.ts (new)
- packages/db/src/hosts/index.ts: the `neon` case of `hostFor` now answers the adapter; test options passed through (`fetch`, `sleep`, `readyTimeoutMs`, `historySeconds`); packages/db/test/hosts/index.test.ts: its case for `neon`, which now answers the adapter; `HOST_NOT_BUILT` goes; docs/DECISIONS.md (new lines at the end)
- packages/db/src/hosts/neon-api.ts, packages/db/test/hosts/neon-api.test.ts: only what the caller of `neonPages` needs to know that a list was cut short

## Interfaces

- `regions.ts`: `NEON_REGIONS = { eu: 'aws-eu-central-1' }` and `neonRegion(region): string`, which throws `HostError('region')` "Neon has no region for <region>;
  use --host postgres with a database made by hand" for any other, `ca` included. Part 31 (TS7B) adds North America there.
- Environment: `NEON_API_KEY` (missing: `HostError('config')`, only when the adapter is used, never at import or start-up), `NEON_API_URL` (empty: Neon's own).
- `create`, in this order:
  1. with a stored `projectId`: `GET /projects/<id>`; 404 is `failed` with "the stored project is gone";
  2. without one: `GET /projects?search=erp-<id>&limit=400` over every page, exact name `erp-<id>`: one match is adopted (a run that stopped between Neon's
     answer and the stored reference must not make, and pay, a second project); two are `mismatch`. An answer with a non-empty `unavailable_project_ids` is
     incomplete: it is asked again, bounded, then `failed`; it never means "none exists";
  3. else `POST /projects` with `{ "project": { "name": "erp-<id>", "region_id": …, "pg_version": 16, "history_retention_seconds": 2592000, "default_endpoint_settings": { "suspend_timeout_seconds": 300 },
     "branch": { "database_name": "erp", "role_name": "erp_owner" }, "store_passwords": true } }`; `-1` (never suspend) in place of 300 for `shared` (0 would mean Neon's default).
     The history is sent because Neon's default is one day, while docs/plan/COSTS.md counts on 30 days and the restore source takes the shortest history of all projects; a plan that
     refuses it (400, 403, 422) is `failed` with "Neon refused the project: check the plan's restore history (30 days needed) and project limit", without Neon's text;
  4. `saveRef({ projectId, branchId, endpointId, database, role })` at once (for an adopted project from `GET …/endpoints`, the `read_write` one);
  5. wait, bounded (120 s, poll 1 s), as the restore source does: `GET …/branches/<branchId>` answers `ready` and `GET …/endpoints/<endpointId>` `active` or `idle`;
  6. the owner URL from the creation's answer, else from `GET …/connection_uri?database_name=&role_name=&pooled=false`.
- `neonPages` stops without an error after 100 pages, on an empty page with a cursor and on a repeated cursor (review of TS6BS03). For this search a list that ended with more to read is `failed` too: never `POST` after it. Change `neonPages` as little as needed for the caller to know it (the restore source keeps its answers), and add one test with a client that always answers another cursor.
- An adopted or stored project in another region, or not PostgreSQL 16, is `mismatch`. Only `POST` is never repeated by the adapter; 423 and 5xx on reads and deletes are tried again, bounded, with `neonPages` and `neonUntil` of `neon-api.ts` (no second loop of either kind).
- `ownerUrl` is composed from the answer: of the query parameters only `sslmode` and `channel_binding` stay (the driver knows both; it sends any other to the
  server as a setting), and `sslmode` is `verify-full` (Neon's certificates are publicly signed; with `require` the driver accepts any), unless the host is loopback. Hosts pass `neonEndpointHost(…, client.local)`.
- `poolerHost` is `connection_parameters.pooler_host`; for an adopted project the direct host with `-pooler` after its first label (loopback: the same host).
- `remove` deletes the project of `providerRef`; 404 is done; an empty reference searches by the exact name first. It never deletes a project whose name is not `erp-<id>`.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- `index.ts` and the adapters import each other: use what you import from `index.ts` inside functions only, never while the module loads. Options are read at the first `create` or `remove`, as the other adapters do, and an error of `saveRef` passes through unchanged.
- The live test creates a real project, so it runs only when `NEON_API_KEY` is set **and** `ERP_LIVE` is `1` (`pnpm test:live neon` sets it): in every other
  run it is skipped, also where the key is in the environment. You do not run it.

## Tests

`neon.slow.test.ts` against the stand-in (one per file, port 0): create for `dedicated` and `shared` (the recorded body), a database that answers `select 1`; again with the stored reference; again with
an empty reference (adopted, one project); an incomplete search (`hideProjects`: once it goes on, always it is `failed` and no `POST` was made); the body's history, and a plan that refuses it; `saveRef` before the wait; `readyAfter` of 1 and 3; a 423 on delete; remove twice; region `ca` refused with no request made; a foreign project name never deleted.
`neon.test.ts`, with an injected `fetch` and Neon-shaped answers: a `.neon.tech` host pair, the kept and dropped query parameters, a host outside `.neon.tech` refused, no key,
password or URL in any error. `regions.test.ts`. `neon.live.test.ts`: create `erp-live<hex>` in `eu`, `select 1` over the owner URL, remove in `finally`, remove again (`historySeconds` 21600: the account is on the free plan, docs/ACCOUNTS.md).

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/neon.test.ts:7 packages/db/test/hosts/neon.slow.test.ts:12 packages/db/test/hosts/regions.test.ts:2 packages/db/test/hosts/neon-api.test.ts packages/db/test/hosts/index.test.ts packages/db/test/hosts/local.slow.test.ts tools/neon-mock/test/server.slow.test.ts packages/server-admin/test/restore/neon.test.ts packages/server-admin/test/lifecycle/branch.test.ts` prints ok
- `NEON_API_KEY=x pnpm exec vitest run packages/db/test/live/neon.live.test.ts` reports the file skipped and makes no request
- `git grep -n "HOST_NOT_BUILT" -- packages tools` finds nothing
- docs/DECISIONS.md has lines `- TS6BS05: …` for: adoption by name, the names stored in `provider_ref`, `-1` for shared, the 30 days of history, `verify-full`, and that the API was read in the OpenAPI file of `@neondatabase/api-client` 2.7.3

## Out of scope

Roles, credentials, migrations (TS6BS10), the command (TS6BS11); `.env.example` and HUMAN_TODO (TS6BS16). Rule 14: the Neon client exists (TS6BS03); no other search.

## For the reviewer

Read this step's own diff and, as its only review, the whole of TS6BS04 (`git log --grep '^TS6BS04: '`: tools/neon-mock/**, `PORTS`): its shapes against its brief, loopback only, databases dropped, honest tests. In tools/neon-mock/server.mjs only this track's additions are to be read; the branch half is track T11F's, reviewed there.
Can the adapter end with two projects for one id, or with a project nobody knows?
