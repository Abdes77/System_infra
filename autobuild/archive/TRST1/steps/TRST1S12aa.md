# TRST1S12aa · Make the restore tests' share of `pnpm verify` small enough for the accept limit

## Outcome

`pnpm verify` on this machine finishes well inside the 1000 s limit `pnpm accept:run` gives the
suite `verify` (`tools/accept/suites.json`): **at most 850 s measured**, on freshly reset test
databases and again after one more verify. In TRST1S12a's accept run `verify` timed out at 1000 s
twice; a direct `node tools/verify.mjs` took 857 s. On `main` the last verify took 723 s (738
files); the track's restore tests (captures, scratch databases, the per-case timeouts of
TRST1S10b) added roughly 250 to 300 s. That share is the track's own, so it is made smaller here
by making the tests cheaper, never by testing less. The same cases and assertions do less
repeated database work:

- **One capture and one set of seeded tenants per file**: where several cases each seed tenants
  and take a capture (`captureFakeSnapshot`, `kit.capture`, `capture(` in `support.ts` /
  `swap-support.ts`, a `pg_dump`), seed and capture once in `beforeAll`. A case that needs its own
  state keeps its own seeding, on top of the shared base where it can. Each file still makes at
  most one capture of its own (TRST1S03's rule).
- **Scratch databases reused within a file** (`create database ... template`, `fake.open`/`reopen`,
  `scratch.ts`'s `erp_trst1_...` copies in `other-tenants.test.ts`): create once per file and reset
  what a case changed, wherever the assertion does not depend on the copy being new. Clean-up stays
  as TRST1S10b made it: every copy is dropped by its file, also when a case fails or times out.
- **No repeated full captures** of a whole database where a case needs one tenant's rows or a copy
  the file already has.
- **Shorter polling waits**: waits on a job, phase or lease poll at a short interval and stop as soon
  as the condition holds instead of fixed sleeps; each wait's overall deadline stays the same or longer.
- Anything else that removes repeated work without changing what a case proves.

**Never**: lower or loosen an assertion (`toBe` to `toBeGreaterThanOrEqual`, exact list to
`arrayContaining`, a count to "at least"); drop, skip, merge away or make conditional a case;
reduce the tenants, moments, rows or databases a case checks; add `retry`; move a test out of
`pnpm test`/`pnpm verify`; raise any timeout or limit (per case, per hook, `vitest.config.ts`,
`suites.json`, `plan.verify_timeout_s`); touch a test of another track. Shared state must not let
one case's changes reach another's assertions (each case resets what it changes or works on its own
tenant). Files run in parallel, so per-file scoping by tag, tenant and source database (design 2.3,
TRST1S10b) stays exactly as strict.

**Measurement** (the proof). Full runs take 13 to 16 minutes, longer than you can wait on one
command: run them in the background and poll the log. Never two full runs, or a full run and a
restore-folder run, at the same time. Stop every server you start.

1. Before any change: `select pg_size_pretty(pg_database_size('erp_test'))`, then a timed
   `pnpm test --reporter=default --reporter=json --outputFile.json=<scratchpad>/before.json`. From
   the JSON (`testResults[].startTime`/`endTime`, `assertionResults`) make a table of the owned
   test files (duration, test count) and the ten slowest files overall.
2. Change; iterate on the restore-folder command of "Done when", not on full runs.
3. When final, on the same (not reset) databases: the same timed run into `after.json`, same table.
   Each owned file's test count equals its count before.
4. Reset the local test databases (environment action, nothing committed), with no run going: as
   the local superuser drop exactly `erp_test`, `erp_test_platform`, `erp_test_tenant`,
   `erp_test_tenant_b` (`drop database ... with (force)`; never `erp_dev`), then `pnpm db:setup`,
   `pnpm db:migrate --target test`, `pnpm db:migrate --target split`. `erp_test` grows with every
   run (closed test tenants stay), slowing every capture and copy; hence two measurements:
5. timed `pnpm verify` on the fresh databases
   (`s=$(date +%s); pnpm verify > <scratchpad>/v1.log 2>&1; echo $? $(( $(date +%s) - s ))`);
6. timed `pnpm verify` again (after one verify). Both at most 850 s, or back to step 2.

After the final pair run only the short commands of "Done when"; do not reset again: the gate times
one more `pnpm verify` (fails above 900 s) on the databases as you leave them.

`packages/server/test/security/F-14-logo-only.test.ts` (another track's) once timed out at 5 s
under this load: do not touch it; if it fails in your runs, report it with the run's time.

`docs/DECISIONS.md`: append one line `- TRST1S12aa: ...`: what is shared or reused per file, that
nothing was lowered, dropped, moved or given more time, the verify times before and after.

Report (`autobuild/reports/TRST1S12aa.md`): lines `Verify before:` (TRST1S12a's 857 s direct and
over 1000 s in the accept run, your step-1 time), `Verify fresh:`, `Verify after one:` (seconds),
`erp_test size:` (before reset, after reset, after the runs), the before and after tables, per file
what changed (shared, reused, waits shortened) with its test count before and after, and
`Other failures:` (another track's test failing in your runs, or "none").

## Read

- `autobuild/reports/TRST1S12a.md` section "Diagnosis of the two failing suites"
- `docs/DECISIONS.md` lines `- TRST1S10b:` and `- TRST1S11a:` (timeouts, clean-up, scoped counts,
  scratch names the tests must keep)
- `packages/server-admin/test/restore/support.ts`, `swap-support.ts`, `scratch.ts`
- the restore test files, slowest first from your "before" table; grep for `capture`, `beforeAll`,
  `it(`, `template`, `open(`, `sleep`, `setTimeout`, `seed` rather than reading every file whole

## Owns

- `packages/server-admin/test/restore/**` except `fixtures/neon` (tests and helpers, including
  `other-tenants` and `outside`)
- `packages/db/test/restore/**`, `packages/db/test/snapshot.test.ts`, `snapshot-fake.test.ts`
- `tools/tenant-restore/test/**`, `tools/tenant-restore/cli-read.test.ts`
- `packages/server/test/isolation/tenant-restore.test.ts`,
  `packages/server/test/isolation-jobs/tenant-restore.ts`
- `docs/DECISIONS.md` (one line appended)

Helpers stay backward compatible: an export another file uses keeps its name and behaviour.

## Do not change

- Product code: every `packages/*/src`, `apps`, `templates`, `tools/tenant-restore/cli.ts` and
  `capture.ts`, `tools/rehearse`, `tools/db`, migrations, `package.json`. If a test cannot be made
  cheaper without a product change, say so in the report and leave the product.
- `vitest.config.ts`, `tools/verify.mjs`, `tools/accept/**`, `tools/checks`, `tools/kpi`, frozen
  contract tests, `fixtures/neon`, `packages/db/test/tenant-tables.test.ts` (KR3, TRST1S02's).
- Every test of another track: `packages/server/test/security/**`, the other files of
  `packages/server/test/isolation`, `isolation-jobs`, `isolation-inputs`.

## Interfaces

- Consumes: `fakeSource({ tag })`, `listFakeRunCopies`, `dropFakeDatabases` (TRST1S03),
  `restoreKit`, `dropRunCopies` (TRST1S10b), `scratch.ts` (TRST1S11a).
- Provides: the same tests, cheaper; TRST1S12ab runs `pnpm accept:run` with `verify` in it.

## Done when

- timed `pnpm verify` exits 0 in at most 850 s on fresh test databases and after one verify; the
  report gives both, the time before, and the per-file tables; owned files' test counts unchanged
- `pnpm test packages/server-admin/test/restore packages/db/test/restore packages/db/test/snapshot tools/tenant-restore packages/server/test/isolation/tenant-restore.test.ts` passes
- KR commands pass: `pnpm test` and `pnpm test:split` of
  `packages/server-admin/test/restore/other-tenants.test.ts packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts`,
  `pnpm rehearse:tenant-restore --gate`, and `pnpm kpi:k1 --gate` (it reads `isolation-jobs`)
- `git diff` touches only owned paths; nothing lowered, dropped, moved or given more time
- no database named `erp_rst...` or `erp_trst1_...` is left; the `- TRST1S12aa:` line is written

## Review

Opus at high checks two things. Nothing weakened: every case and assertion there with the same
strength, test counts per file equal, no timeout or limit raised, nothing out of `pnpm test`, no
other track's file changed. Sharing sound: no assertion depends on another case's changes or on case
order, shared databases and tenants still scoped to the file (tag, tenant ids, source database) and
dropped by it, TRST1S10b's scoped counts still count every row the case's own calls could write.

## Out of scope

- `test:split` as a whole, CF-9 of `client-functions.test.ts`, the `test:split` limit (another
  track's; TRST1S12ab reports them), `F-14-logo-only.test.ts`, a committed prune of `erp_test`
  (`tools/db`), the acceptance run (TRST1S12ab).
