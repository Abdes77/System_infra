# TRST1S10b · Harden the restore tests against load: per-case timeouts, own clean-up, own staff-log rows

## Outcome

The restore tests of the done steps TRST1S03 to TRST1S10 pass every time under the load of
`pnpm verify`, with every assertion they have today. Two of them failed now and then in the gates
of TRST1S03, S04, S05b, S06, S08, S09 and S10 (each passed on the gate's rerun), and TRST1S11a and
later steps run them again:

1. `packages/server-admin/test/restore/source.test.ts`: the case "opens the latest capture at or
   before the moment, and closes it" makes eight run copies with `create database ... template`
   (four moments, `open` and `reopen` each) under vitest's default 5-second case timeout. Under
   load it times out, vitest abandons it while its copy still exists, and the next case "refuses a
   moment before the first capture and an unknown database" then fails on
   `expect(await listFakeRunCopies({ tag: TAG })).toEqual([])` (and the sweep case's exact count
   `second.length + copies` would too). One timeout cascades into two or three failures.
2. `tools/tenant-restore/test/cli.test.ts`: the case "an unknown, a disabled and a support member
   are refused on each sub-command, nothing written" counts every `tenantRestore.%` row of
   `platform.staff_audit` (`auditRows()` with no staff id) before and after. Any other test file
   that writes such a row meanwhile (the restore files run in parallel) makes it off by one. This is
   a race in the test, not in the command.

Wanted, without changing product code and without lowering any assertion:

- **Explicit timeouts sized for database copies under load.** Every case (and hook) in the restore
  test files that copies a database (`create database ... template`, `fake.open`/`reopen`,
  `captureFakeSnapshot`, `pg_dump`/`pg_restore`, a full `advanceRun`) gets an explicit timeout as
  the third argument of `it` (or `beforeAll`/`afterAll`), named as a constant in the file like the
  existing `HOOK_MS`/`CASE_MS` (for example `COPY_CASE_MS = 60_000`; 90 to 120 s where a case makes
  many copies or runs a whole restore). Measure the copy time first (below) and size each value at
  several times the slowest copy you see under load, so it holds as the test database grows. A
  case that copies nothing keeps the default.
- **Own clean-up that survives a timeout.** A case that opens run copies closes them in `finally`
  (or records every `ref` it opens and an `afterEach` closes them), so a failed or timed-out case
  leaves nothing that the next case of the file sees. The `afterEach` drops only **run copies of
  the file's own tag** (`fake.close(ref)` for the refs the case opened, or `dropFakeDatabases` of
  `listFakeRunCopies({ tag })` names); it never drops the file's captures, which later cases need,
  and never touches another tag. `afterAll` keeps its full sweep of the tag.
- **Staff-log and run-table assertions scoped to the test's own rows.** Every count or list of a
  shared table (`platform.staff_audit`, `platform.tenant_restore_runs`, the jobs tables, audit
  tables) is limited to what this file made: its staff members' ids, its tenants' ids
  (`target = 'tenant:<id>'`) or its run ids. For the refused-members case of `cli.test.ts`: count
  the `tenantRestore.%` rows whose `staff_id` is one of the file's staff members (owner, disabled,
  support) **or** whose target names the case's tenant or run, before and after, so any row the
  refused calls could write is still counted (an unknown member has no staff id; a row for it
  would still name the tenant or run). The assertion stays "equal before and after".
- **The same pattern elsewhere.** Look through the other restore test files for the same two
  patterns (a copy, capture or whole restore under the default 5-second timeout; a count of a
  shared table not scoped to the file's own ids) and fix each the same way:
  `packages/server-admin/test/restore/{auth,dry-run,guards,procedures,swap,neon}.test.ts` with
  `support.ts` and `swap-support.ts`, `packages/db/test/snapshot.test.ts`,
  `packages/db/test/snapshot-fake.test.ts`, `packages/db/test/restore/*.test.ts`,
  `packages/server/test/isolation/tenant-restore.test.ts`. A shared clean-up helper may go into
  `support.ts` (additive: its existing exports keep their names and behaviour; TRST1S11a uses them).
- **Not weakened.** No assertion removed, loosened (`toBe` to `toBeGreaterThanOrEqual`, an exact
  list to `arrayContaining`, fewer cases, fewer moments, fewer databases), skipped, retried or made
  conditional; no `retry` option; no global timeout raised in `vitest.config.ts` (protected). A
  scope added to a count must still catch every row the case's own calls could write. Each file
  still makes at most one capture of its own (TRST1S03's rule).
- **The local test database.** `erp_test` grows with every verify (closed test tenants stay), which
  makes every `pg_dump` and `template` copy slower. First measure at today's size (report
  `select pg_size_pretty(pg_database_size('erp_test'))` and the slowest copy you saw) and size the
  timeouts there. Then, as an environment action only (no committed change), you may reset the
  local test databases once, while none of your test runs is going: drop `erp_test`, `erp_test_platform`,
  `erp_test_tenant`, `erp_test_tenant_b` (`drop database ... with (force)` as the local superuser,
  never `erp_dev`), run `pnpm db:setup`, `pnpm db:migrate --target test` and
  `pnpm db:migrate --target split`, and report the size after. The tests must pass both before and
  after a reset; do not rely on it. Do not change `tools/db` (the prune is not this step's).
- `docs/DECISIONS.md`: append one line `- TRST1S10b: ...` saying what was hardened (per-case
  timeouts, own run copies closed, counts scoped to own rows; nothing lowered) and in which files.

## Read

- `packages/server-admin/test/restore/source.test.ts` (whole), `support.ts`
- `tools/tenant-restore/test/cli.test.ts` lines 1-260 and 425-452 (`auditRows`, the refused-members
  case, the staff-log case)
- `packages/db/src/snapshot-fake.ts` lines 223-300 and 480-515 (`listFakeRunCopies`,
  `dropFakeDatabases`: what a tag and a source database scope)
- `packages/server-admin/src/restore/fake.ts` (`open`, `close`, `sweep`)
- the other files above: grep for `it(`, `fake.open`, `capture(`, `advanceRun`, `staff_audit`,
  `tenant_restore_runs`, `count(` instead of reading them whole

## Owns

- `packages/server-admin/test/restore/{source,auth,dry-run,guards,procedures,swap,neon}.test.ts`,
  `packages/server-admin/test/restore/support.ts` (additive), `swap-support.ts`
- `packages/db/test/snapshot.test.ts`, `packages/db/test/snapshot-fake.test.ts`,
  `packages/db/test/restore/**`
- `tools/tenant-restore/test/**`
- `packages/server/test/isolation/tenant-restore.test.ts`
- `docs/DECISIONS.md` (one line appended)

## Do not change

- Product code: every `packages/*/src`, `apps`, `templates`, `tools/tenant-restore/cli.ts`,
  `tools/tenant-restore/capture.ts`, every other `tools/` path, migrations, manifests: the tests are
  hardened, the behaviour they test is not touched. If a test cannot be made robust without a
  product change, say so in the report and leave the product as it is.
- `vitest.config.ts` (no global timeout or retry), `tools/verify.mjs`, `tools/checks`, frozen
  contract tests.
- `packages/server-admin/test/restore/outside.test.ts`, `fixtures/neon`,
  `packages/db/test/tenant-tables.test.ts`, and `other-tenants.test.ts` (TRST1S11a's).

## Interfaces

- Consumes: `fakeSource({ tag })`, `listFakeRunCopies`, `dropFakeDatabases` (TRST1S03), `restoreKit`.
- Provides: the same tests, robust under load; TRST1S11a runs them as its check and uses `support.ts`.

## Done when

- `pnpm verify` exits 0; the report gives its total time
- one loaded run passes: `pnpm test:split packages/server-admin/test/restore` started in the
  background, and `pnpm test packages/server-admin/test/restore tools/tenant-restore` beside it
  (the split run copies other databases, so its captures and copies are scoped apart by source
  database, design 2.3; it is load, its own result is reported). The gate repeats this three times
  in a row and fails on any failure of the foreground run; it takes long, so run it once yourself
  and leave the three to the gate
- `pnpm test packages/server-admin/test/restore/source.test.ts` alone still finishes within 60
  seconds (TRST1S03's budget; the report gives the time)
- `git diff` of the step touches only the owned paths; no assertion is lowered (the report lists,
  per file, each timeout added, each clean-up added and each count scoped, with the rows it still
  counts)
- no database named `erp_rst...` or `erp_trst1_...` is left
- the `- TRST1S10b:` line is in `docs/DECISIONS.md`; the report gives `erp_test`'s size before and
  (if reset) after

## Review

Opus at medium reads the diff for one thing: nothing was weakened. Every assertion that was there
is there with the same strength, every scoped count still includes every row the case's own calls
could write, timeouts are per case and not global, `afterEach` drops only the file's own run
copies, and no product code changed.

## Out of scope

- The flakes outside the restore track (`autobuild/FINDINGS.md` items for other tracks), the growth of
  `erp_test` as a committed fix (prune or reset in `tools/db`), any engine or command behaviour,
  `other-tenants.test.ts` (TRST1S11a).
