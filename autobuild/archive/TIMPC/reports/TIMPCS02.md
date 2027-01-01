STATUS: DONE

Verify: github

## Done when

1. `pnpm db:migrate` exits 0 and a second run applies nothing. First run: `migrate: applied tenant/4010_intake_setup.sql to erp_dev`,
   `migrate: ok, 1 file(s) applied`. Second run: `migrate: ok, 0 file(s) applied`. A third run, with its exit code read by itself: 0.
2. The eleven test files of the brief in one `pnpm test` run: exit 0, `Test Files 11 passed (11)`, `Tests 867 passed (867)`.
3. `intake-tables.test.ts` (in that run): from the catalog the columns with type, null and default, the key, the six checks, the four comments, no foreign key and
   the isolation policy; both states and one refused; `items` with 500 and 501 entries; `wishes` at 1,048,576 bytes, `items` and `made` at 2,097,152, each also one
   byte over and with characters of two bytes; the wrong JSON shapes; one row a project, the same project id in two tenants; B's row neither seen, changed, deleted
   nor written with A's id set. A test of its own reads from the catalog that `intake_projects` is the only intake table with a column `version`.
4. `sweep.test.ts` (in that run): the set-up row is gone with its project (by the call of the person and after 31 days), it is there after the staging sweep of day
   30, and, with more links than one commit holds, it is still there with the project before the last commit. Tried out and put back: without the new `deleteRows`
   line 3 tests fail; with the line moved before the early return for a full slice the test of the slices fails.
5. `pnpm contract:record`: exit 0. It records nothing and prints only its own `contract:record: nothing to record` (besides pnpm's header).
6. `node autobuild/steps/timpc-checks.mjs static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`, `timpc-checks static ok`. Run once, last.

Also run: the plan's `paths` and `lines 12` checks: ok. `packages/server/test/isolation/intake.test.ts`, `packages/server-admin/test/restore/intake.test.ts` and
`packages/server/test/procedures/audit.test.ts`: `Test Files 3 passed (3)`, `Tests 129 passed (129)`. The isolation tests of the jobs
(`packages/server/test/isolation-jobs/`) were not run here: the path matched no test file by itself. GitHub's run covers them.

## What was built

- `packages/db/migrations/tenant/4010_intake_setup.sql`: the table as in the brief; why the lock is `revision` and not `version` stands in the file.
- `tenant-tables.ts` (`restore`, `pageRows: 3` with the reason), `schema/tenant.ts`, `export-columns.ts`, `ORDER` in `intake/store.ts`, one `deleteRows` in part 6 of
  `jobs/intake-sweep.ts`, and the lists of the tests. The pin of `restore` tables moves from 65 to 66.

Rule 14: nothing generic or standard is implemented here (a table of our own and its entries in our lists), so no search was made. Used what is there:
`tenant_fn.protect`, `deleteRows`, the row factories. No dependency added, no file copied.

Deviations: none from the brief. Two choices, each with its line in `docs/DECISIONS.md`:
- The audit entry of `project.delete` does not count the set-up row; it goes in the same commit as the project, which is counted.
- Three rows a page are about 16.5 MiB at the very worst, more than the 10 MB the other intake tables keep to; the brief sets the 3.

Skipped: none.

For the reviewer:
- `plan_before` has no check of shape or size, as the brief's table gives none; `intake_projects.plan`, from which it comes, has none either.
- The briefs TIMPCS04 to TIMPCS06a were searched for what they store (`wishes`, `chosen`, `counts`, `made`, `plan_before`, both versions), not read whole. Every
  value found has a column. The full comparison is the review's.

For the chain session:
- Two tests have a new title: in `sweep.test.ts` "goes 30 days after the last activity; the project, its runs, links and set-up stay" (was "its runs and links stay"), in
  `tenant-tables.test.ts` "has 66 restore, 69 keep, two counters, nine transient and seven guard" (was 65). `tools/test/count-baseline.json` was not touched.
- `docs/ARCHITECTURE.md` was not changed; its text on the intake does not name the new table yet.
