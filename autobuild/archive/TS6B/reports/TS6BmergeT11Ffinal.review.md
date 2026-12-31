# Independent review: merge 2468564bf of T11F's final head aefcedae7 into TS6B

No changes needed. **Verdict: approved, with one full `pnpm verify` of the merged tree owed.**

Verify: not run by this review. No product code and no test was changed here, so none was started. This review does not know whether one ran on 2468564bf; if none did, it is owed.

Reviewed: `git show --remerge-diff 2468564bf`, and every file both tracks changed, compared with both parents. The later commit 619cd2e8d touches `autobuild/` only.

## 1. Databases, roles and tenants

- `packages/db/src/purge.ts`: right. Every statement runs as `admin` on the pool of the id asked for (`openTenantPool`, `tenantStatement`), with the caller's `env` passed to each call. The tenant id is checked as a UUID and bound as `$1`; the database is the one of the tenant's platform row (cached up to 60 s, as the kept warning says).
- `packages/server-admin/src/lifecycle/archive.ts`: T11F's final form. `configuredOf` takes the registry's list; when the registry cannot be read it takes the environment's list and the hourly part throws the registry's error, so nothing is silent. A claim takes only runs of those databases, and the copy lists only tenants whose `database_id` is the run's.
- `packages/server-admin/src/lifecycle/branch.ts` (T11F's file, which already held TS6BS09a's rule): an export reads a Neon branch only when the environment names the database and the database has a project of its own; otherwise it reads live. No fallback to the platform's project.
- `packages/server-admin/src/lifecycle/alert-rules.ts`: `servedDatabaseIds` (this track) with T11F's comparison in lower case. A registry that cannot be read throws, so the rule neither opens nor closes an alert. `packages/server-admin/src/fleet/alert-rules.ts` is not changed by the merge and uses the same list.
- `packages/db/src/archive-drop.ts`, `tools/db/parts.mjs`: the drop and the list of runs left alone both come from `ownerTargets`, so each `copied` run gets a line: dropped, refused, waits, an error, or "stays copied". The repaired `unreachedArchiveRuns` is right: with T11F's form a run whose sealed credential does not open would have been named twice. A `disabled` or `retired` database that the environment does not name is now named and its part is left. `owner-lists.slow.test.ts` covers the cases.
- `removeDatabase` (this track) beside T11F: it needs a `retired` row without tenants and keeps the row, so an id is not used again and old archive runs cannot meet a new database.
- Small, left as it is: for a `disabled` database the line says "no migrator URL of this database here", where the reason is its state. `docs/RUNBOOK.md` explains it.

## 2. Staff access

- `tenants.export`: checks a running deletion, writes the `staff_access.export` row, then creates the operation. No row, no operation.
- `lifecycle.exportLink` and `lifecycle.archiveLink`: the row is committed before `signGet`; a failed write throws and no link is made. For a deleted tenant the export link answers `export_expired`; the archive link is made and recorded in `platform.staff_audit` only, as decided earlier.
- `staffTenantDb`: refuses `deletion_running` before the row and again after its commit, also on a second open in one request.
- `logged.test.ts` is T11F's final file. Every test title of this track's version is in it, plus the four tests on a running deletion and the two entries for `purgeTenantBatch`.

## 3. The release

- Both live workflows equal their copies byte for byte. `migrate` runs `pnpm standby:migrate --all`, then `pnpm db:versions --gate`, with `DATABASE_SECRET_KEYS` and the three standby secrets in the job's `env`. Without the migrator secret it says so and does nothing; `deploy` then refuses unless a Vercel secret is missing too. The hourly job has the keys in its last step only.
- The new check refuses all 44 old fixtures (run on the folders of 7bb4e9121). That alone proves little, since any difference is refused, so the literals and rules of `ci-workflow.test.ts` were tried in a scratch script outside the repository:
  - each of the 278 lines of the two copies that are not blank or comments was removed in turn: 278 refused, 0 missed;
  - 21 mutations that repeat old fixture cases on today's files, and one that opens the gate of `migrate`: all refused. The other old cases are held by the full literal and the mutation rows already in the test file.
- What changed in kind, not in result: some old rules are now held by the literal alone, not by a rule of their own as well (`e2e`: no `if:`, no retries, no `continue-on-error`; hourly: every step gated, time limit, `cancel-in-progress`, triggers). That is main's design; whoever edits the literal must read it. The rules for `STANDBY_REPLICATOR_URLS` and `STANDBY_SOURCE_URLS` hold but have no mutation row in the test file; both were tried in the script.

## 4. Contract and record lines

- Frozen file changed by the merge: `docs/contracts/tenancy.md`. It equals T11F's file. Against this track's it gains one clause, `tenant.country_pack_entities` without `DELETE` (T14K, through main); T11F's §1.7 and §2.5 are there and nothing of this track is gone.
- `tools/contract-frozen.json` holds the file's real hash (7d524467…).
- The hashes named in the lines of 9a3f15bc… and 7d524467… were computed from the commits (b97228fce, 1dfc31f3c, a909c34c5, aefcedae7) and are right. Turning 9a3f15bc… into a change record follows `docs/HOWTO.md` (a hash can be a merge parent once), and the review it names covers that hash.
- `docs/DECISIONS.md`: no line of T11F is missing. Two lines of this track are not there word for word, both record lines of `tenancy.md`: 9a3f15bc… (rewritten as above) and 8d39085f…, which stands in T11F's wording. The four new prose lines match the code; for the readings line, only that `autobuild/kpi.json` differs from T11F's in the K1 detail was checked, no KPI was measured again.

## 5. Tests where both sides met

- `sealed-path.test.ts`: 5c is this track's and 5d is T11F's, both with every assertion. 5d removes one table's rows of the file's tenant before case 6, which reads its own state and passes.
- No `expect` or test title of T11F was removed from a test file that this track also has.

## Commands

| Command | Exit |
| --- | --- |
| `pnpm typecheck` (answered from the cache, 44 of 44) | 0 |
| `pnpm lint` | 0 |
| `pnpm check` | 0 |
| `node tools/checks/frozen.mjs --reviewed` | 0 |
| vitest: sealed-path, parts-cli, db and server-admin lifecycle, tenant-access, export-delete, cron, ci-workflow: 373 passed | 0 |
| vitest with `ERP_SLOW_TESTS=1`: owner-lists, archive-drop, purge-all, archive, delete-all: 37 passed | 0 |
| vitest: db registry, dated, write-path; server isolation; server-admin gate, fleet, report, tenants, overrides: 3,419 passed | 0 |
| vitest with `ERP_TEST_ENV=split`: db registry, dated, lifecycle; server-admin lifecycle, tenant-access, export-delete; isolation/lifecycle: 409 passed | 0 |
| vitest: tools/checks, tools/db, tools/kpi, tools/rehearse, apps/admin, api-contract-admin: 1,194 passed | 0 |

## Owed

- One full `pnpm verify` on the merged tree, unless one already ended on it.
- Not run here: the browser suites, the slow stack and full-export tests (`stack.slow`, `export-full.slow`), the acceptance suites, the KPI measurements, and any hosted run of the workflows.
