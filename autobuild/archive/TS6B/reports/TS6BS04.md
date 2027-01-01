STATUS: DONE

TS6BS04: the Neon stand-in also creates projects with a database.

## Built

- `tools/neon-mock/server.mjs`: T11F's file extended with `POST /projects`, `GET /projects` (search, limit, cursor, `unavailable_project_ids`), `GET /projects/{id}`, `/endpoints`, `/connection_uri`, `DELETE /projects/{id}`; options `apiKey` and `maxHistorySeconds`; members `projects()`, `requests`, `fail()`, `hideProjects()`. `tools/db/lib.mjs` is loaded by dynamic import at the first project creation only. `close()` and `/_mock/reset` drop the databases.
- `tools/neon-mock/test/server.slow.test.ts` (new, 17 cases).
- `packages/server-admin/test/lifecycle/neon-mock.d.ts` (added members only), `tools/dev/lib.mjs` (`neonMock: 12113`), one line in `docs/DECISIONS.md`.

## Done when

1. `pnpm verify` (with `NEON_API_KEY` unset), one full run in the background to its end; Test Files 1809 passed, 27 skipped; Tests 72607 passed, 50 skipped; `verify: ok in 1874.8 s`.

Verify: exit 0 in 1875 s

2. `env -u NEON_API_KEY node autobuild/steps/ts6b-checks.mjs tests tools/neon-mock/test/server.slow.test.ts:16 packages/server-admin/test/lifecycle/branch.test.ts packages/server/test/isolation/lifecycle.test.ts` printed `ts6b tests: ok, 41 test(s) of 3 file(s) passed, none skipped`. The last two files are unchanged.
3. After the tests, `psql` counted 0 databases like `erp_neon_%`; `pgrep` found no stand-in, vitest or stack process.
4. `docs/DECISIONS.md` ends with the `- TS6BS04: one Neon stand-in for branches (T11F) and projects (TS6B), ...` line, worded as the brief gives it.

## Choices where the brief is silent (for the TS6BS05 reviewer)

- Projects are listed in id order, so a cursor keeps its place when a listed project is deleted between pages. `pagination.cursor` is the last id of the page, or the given cursor (empty at first) when the page is empty. The default limit is 10.
- A hidden list answer holds no projects and names every matching one.
- Defaults of a creation without the field: region `aws-us-east-2`, version 17, suspend 0, history 86400 (or `maxHistorySeconds` if lower), names `neondb` and `neondb_owner`.
- The regions accepted are a fixed list of Neon's AWS and Azure region ids.
- `requests[].path` includes `/api/v2` and the query. Calls refused with 401 are not listed, as `/_mock/calls` did before. Calls answered by `fail` are listed.
- `projects()` entries carry an extra `database` member (the local database's name).
- The database port in URIs comes from the local admin database URL, else `PGPORT`, else 5432.
- `/_mock/reset` also forgets the deleted ids, along with every project.

Rule 14: no search; the stand-in exists (brief).

Deviations: none.

Skipped: none.
