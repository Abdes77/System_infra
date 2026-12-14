STATUS: DONE

# TRST1S10b: restore tests hardened against load

## Measurements (before the change)

- `select pg_size_pretty(pg_database_size('erp_test'))`: **112 MB** before the work. After this
  step's runs, including one full `pnpm verify`, it was **130 MB**. The optional reset was not
  done, so the tests were sized and proven at the grown size.
- Copy time: `create database ... template` of a 112 MB copy of `erp_test` took 1.76 s on an idle
  server. A loop copying it every 2 s beside the loaded run took 0.27 to 0.89 s per copy before
  the change and 0.23 to 0.86 s after it. Inside the tests, the slowest copy-bearing case under
  load took 8.6 s (`source.test.ts` "opens the latest capture...", 16 copies, split run). The
  slowest whole-restore case took 7.7 s (`swap.test.ts` "resumes between staging pages", split
  run).
- Baseline loaded run before the change, same commands as the gate. The foreground run failed 2
  `swap.test.ts` cases on the 5000 ms default. The split run failed 11 cases: `source.test.ts`
  timed out and cascaded exactly as the brief describes ("expected [ {…} ] to deeply equal []",
  "expected 7 to be 5"), and `swap.test.ts` timed out and cascaded into `run_open` and the
  dependent cases.
- Sizing: `COPY_CASE_MS = 60_000` covers a case with one snapshot or one whole dry run.
  `RUN_CASE_MS` or `MANY_COPIES_CASE_MS = 120_000` covers a case with many copies or a whole real
  restore. That is at least 12 times the slowest case seen under load.

## Done when

1. **`pnpm verify` exits 0.** I ran `(time pnpm verify)` and it ended with `verify: ok`,
   `Test Files 673 passed | 15 skipped (688)`, `Tests 25464 passed | 24 skipped`, `exit 0`.
   **Total time: 14 min 56 s** (`real 14m55.927s`).
2. **One loaded run passes.** I started `pnpm test:split packages/server-admin/test/restore
   --reporter=verbose` in the background and ran `pnpm test packages/server-admin/test/restore
   tools/tenant-restore --reporter=verbose` beside it.
   - Foreground: `Test Files 9 passed (9)`, `Tests 130 passed (130)`, 56.4 s, exit 0.
   - Split (load): `Test Files 8 passed (8)`, `Tests 107 passed (107)`, 58.3 s.
   - Before the change, this same pair failed 2 foreground and 11 split cases (see above).
   - I ran the pair once; the gate's three repeats are left to the gate.
3. **`source.test.ts` alone stays within 60 s.** `time pnpm test
   packages/server-admin/test/restore/source.test.ts` gave `Tests 9 passed (9)`, Duration 10.23 s,
   `real 0m11.076s` (11.5 s before the change).
4. **The diff stays in the owned paths, and nothing is lowered.** `git status --short` lists only
   the files in the per-file list below plus `docs/DECISIONS.md`. `autobuild/state.json` was
   already modified before the step started and is the orchestrator's. In `git diff -w`, every
   removed line is either an `it(` header or a closing `});` that now carries a timeout, a long
   line that biome wrapped again, the two import lines, `HOOK_MS = 60_000`, and the four
   unscoped `auditRows()` counts. No assertion is removed or changed, and there is no `retry`,
   `skip` or edit to `vitest.config.ts`.
5. **No `erp_rst...` or `erp_trst1_...` database is left.**
   `select datname from pg_database where datname like 'erp_rst%' or datname like 'erp_trst1_%'`
   returns no rows. My measurement databases `erp_trst1_msrc` and `erp_trst1_mcopy` were dropped.
6. **The `- TRST1S10b:` line is in `docs/DECISIONS.md`** (last line). The `erp_test` size is given
   above (112 MB before, 130 MB after; no reset).

## Changes per file

- **`packages/server-admin/test/restore/source.test.ts`**
  - Timeouts: `MANY_COPIES_CASE_MS` (120 s) on "opens the latest capture at or before the moment,
    and closes it". `COPY_CASE_MS` (60 s) on "refuses another tag's ref", "refuses a ref of its tag
    that names a database other than its run copy" and "sweeps only its own tag's old captures and
    copies".
  - Clean-up: a new `afterEach(() => dropRunCopies(TAG), HOOK_MS)` drops only the run copies of
    `TAG`, never its captures and never `OTHER_TAG`. `afterAll` keeps both full sweeps.
  - Cases that copy nothing keep the default: the refusals before any copy and the
    production/remote case.
- **`packages/server-admin/test/restore/support.ts`** (additive only): a new export
  `dropRunCopies(tag)` closes the pools of the tag's run copies, then drops them with
  `dropFakeDatabases(listFakeRunCopies({ tag }) names, { tag })`, and returns the count. A new
  method `RestoreKit.dropRunCopies()` calls it. Every existing export keeps its name and behaviour.
- **`packages/server-admin/test/restore/auth.test.ts`**: `HOOK_MS` went from 60 s to 120 s for the
  `beforeAll` capture and `afterAll`. The six whole-run cases now use the new `RUN_CASE_MS`
  (120 s) instead of `HOOK_MS` (60 s); this raises them, it does not lower them.
- **`packages/server-admin/test/restore/dry-run.test.ts`**: `RUN_CASE_MS` (120 s) on "runs to
  done", "then a resume gives the same report as an uninterrupted run" and "holds none in any
  captured line, ...". The stopped-after-every-key case already had 120 s.
- **`packages/server-admin/test/restore/guards.test.ts`**:
  - `RUN_CASE_MS` (120 s) on "moves a dry run through every phase..." and "works on a run under one
    lease at a time...".
  - `COPY_CASE_MS` (60 s) on "ends a run whose source fails to open...", "cancels a run before its
    swap...", "refuses a run already ending failed...", "refuses a tenant the snapshot does not
    have...", "refuses an online step done since...", "refuses a guard table whose rows
    changed...", "refuses a table that needs a replay hook...", "refuses with a registered guard"
    and "lets a run pass an unchanged guard table...".
- **`packages/server-admin/test/restore/swap.test.ts`**: `RUN_CASE_MS` (120 s) on "a replay hook
  that throws...", "KR2: replaces...", "a cancel during staging...", "ends in needs_command...",
  "resumes between staging pages..." and "leaks no address...".
- **`packages/db/test/snapshot-fake.test.ts`**: `COPY_CASE_MS` (60 s) on "keep another tag's
  captures and copies invisible", which makes a run copy and a capture copy. A new `afterEach`
  drops only the run copies of `MINE` with `listFakeRunCopies({ tag: MINE })` and
  `dropFakeDatabases(..., { tag: MINE })`, never a capture and never `OTHER`.
- **`tools/tenant-restore/test/cli.test.ts`**:
  - The counts are scoped. A new helper `ownAuditRows(ids)` counts the `tenantRestore.%` rows of
    `platform.staff_audit` whose `staff_id` is one of the file's staff members (owner, support,
    disabled; the file now keeps their ids), **or** whose `target` or `detail` names one of `ids`.
  - In "an unknown, a disabled and a support member are refused..." the ids are `[t.tenantId,
    runId]`. In "a tenant with the feature off is refused..." they are `[o.tenantId, runId]`.
    Both still assert equal before and after.
  - The scope still counts every row a refused call could write. The disabled and support members
    are caught by staff id, the owner's feature-off calls by staff id too, and an unknown member
    (no staff id) by the tenant or run it names.
- **Reviewed and left as they were:**
  - `procedures.test.ts`: its copying cases already have `CASE_MS` 60 s, and its staff-log count is
    scoped to `supportId`.
  - `neon.test.ts`: mocked HTTP only, no database copy.
  - `packages/db/test/snapshot.test.ts`: the capture and copy happen in `beforeAll`, which already
    has 120 s; its cases only read.
  - `packages/db/test/restore/*.test.ts`: no copies, and their counts are privilege checks or
    scoped to their own ids.
  - `packages/server/test/isolation/tenant-restore.test.ts`: already has `CASE_MS` 120 s on every
    case and `HOOK_MS` 240 s, and its counts are scoped to tenant ids.
  - `swap-support.ts`: its only count is scoped to its tenant.
  - The other shared-table counts are already scoped: `guards.test.ts` counts runs by its tenant
    ids, `dry-run.test.ts` reads `staff_audit` by run id and takes `stateOf` by tenant or owner id,
    and the cli staff-log case filters on the owner id.

Deviations:
- The `afterEach` that drops the file's own run copies is only in the files whose cases open run
  copies directly (`source.test.ts`, `snapshot-fake.test.ts`). In `guards`, `dry-run`, `swap`,
  `auth`, `procedures` and `cli`, the copies are opened and closed by the engine's runs, some of
  which go on over several cases. No case there lists the tag's copies as a whole: `copiesOf`
  filters by run id and `leftovers` is only checked in `afterAll`. Dropping copies between cases
  there would change what those cases test.
- I did not reset the local test databases (the brief makes it optional). The tests were proven at
  the grown size (112 to 130 MB).
- `procedures.test.ts` "lists the tenant newest first ..." lists every tenant's runs with the
  feature on (`limit: 100`) through the product API and expects this file's two runs among them.
  The list is the behaviour under test, so I could not scope it without changing what the case
  checks, and it has never been seen failing. I left it as it is. It could only fail if more than
  100 runs of tenants with the feature on were created between this file's first case and this
  one.
- Rule 14: no search; the step hardens tests and implements nothing generic.

Skipped: none (no live check in this step). UI deferred: none.
