# TFX2S01 · Staff side and the job queue: no-record-data and the jobs.overview shape made deterministic

## Outcome

Three test cases that failed at random in full `pnpm verify` runs (seen by track TFX1, 9 December
2026, `autobuild/archive/TFX1/reports/TFX1S04.md` and `TFX1S05.md`) pass every time, because what
each raced against is found and removed (QFX2.1): each failure was made to show on the old code,
the cause is named, and each file passes 20 runs in a row while the rest of the whole vitest suite
runs beside it. Report keys (used in the report lines below):

1. `no-record-data`: `packages/server-admin/test/overrides/no-record-data.test.ts`, case
   "every staff procedure but the export answers without the sentinel" (line 86). Seen:
   "Test timed out in 5000ms" (5008 ms). It calls about sixty staff procedures one after another
   on the shared `erp_test`; alone it takes about 0.9 s.
2. `queue-stats`: `packages/db/test/queue-tables.test.ts`, describe `stats`, case "has the shape
   of jobs.overview and counts a waiting job, an active job, a due pointer and an open failure"
   (line 374). This is the jobs.overview shape case TFX1 saw fail (the spec points at
   `packages/server-admin/test/jobs.test.ts`; the case name is from this file).
3. `jobs-overview`: `packages/server-admin/test/jobs.test.ts`, describe `jobs.overview`, case
   "reports a heartbeat, the queue counts and the waiting pointers of the tenant" (line 284), the
   file the spec names, over the procedure `packages/server-admin/src/procedures/jobs.ts`. Not seen
   failing by name: check it for the same race as key 2. Its last describe (four cases) runs only
   under `pnpm test:split`, so the proof allows exactly 4 skipped cases.

**Leads to confirm, not to assume.**

- `queue-stats`: `queue.stats()` (`packages/db/src/queue.ts` line 1296) counts the whole
  `jobs.due` and the open rows of `jobs.failures`, which every test file shares. The case compares
  `after.due.count >= before.due.count + 1` and `after.openFailures >= before.openFailures + 1`:
  any file that deletes or resolves pointers or failures between the two reads (the `afterAll`
  of `jobs.test.ts`, dispatchers, `purgeTenant`, and `pruneTestPointers` of
  `tools/db/global-setup.mjs`, which every new vitest run of the suite starts with) can make the
  count go down. The queue counts themselves are on the file's own scratch queue.
- `no-record-data`: one or more staff procedures whose cost grows with what the whole suite left in
  the shared database (every tenant, every template pin, the job tables, the audit and usage
  rows): `upgrades.candidates` (all tenants on the CRM template, which ~50 test files create),
  `tenants.list`, `jobs.overview` (the real queue: counts over the whole job table), `audit.list`,
  `usage.daily`, `credits.*`. TFX1S04 found the same kind of cause in `cron.test.ts` (a walk over
  every active tenant). Time each call under load first (temporary instrumentation, removed
  afterwards) and repair what is slow: a product procedure that scans unbounded shared data is a
  product bug (repair it in the product, with a test); a test that makes the product read other
  files' rows is a test fault.

**How.**

- **`main` first (read only).** `git fetch origin main`, then
  `git log --oneline HEAD..origin/main -- packages/server-admin packages/db/src/queue.ts packages/db/test/queue-tables.test.ts tools/db/global-setup.mjs`.
  If `main` changed these files, build on that change and say what it did; do not merge `main`.
- **Reproduce on the old code, under load**, each key (the proof stops at the first failure):
  `node autobuild/steps/tfx2-proof.mjs proof nrd-old --runs 100 --load -- pnpm test packages/server-admin/test/overrides/no-record-data.test.ts`
  (names `queue-stats-old`, `jobs-overview-old --skipped 4` for the other two). The load is
  lighter in its first minute than at the end of a full run, so also try an aid that only
  strengthens the condition the cause depends on (as TFX1S04 did with 50,000 extra active
  tenants: many extra rows of the kind the slow call reads, or a loop that deletes old pointers
  and resolves failures while the case runs), and remove the aid afterwards. Long commands run in
  the background (a builder waits about ten minutes on one command).
- **Not reproduced:** if neither 100 runs under load nor such an aid shows the failure, write
  `Reproduced <key>: no` and the `Not reproduced <key>:` line, and leave that test file as it is.
- **Repair the cause.** Scope what a case compares to what it owns without proving less: the
  stats case must still prove that `stats()` has the shape of `jobs.overview` and counts its own
  waiting job, active job, due pointer and open failure (for example: count its own rows in the
  same read, or hold off the deleters it races with by an event or lock they already take, not by
  waiting). A product change keeps every signature of `Queue` and of the staff procedures.
- **Not allowed** (`tfx2-proof.mjs loosen` and `kept` refuse them): a longer limit (a `timeout`
  option, a numeric limit argument, a vitest setting), `setTimeout` or a sleep, `retry`, `skip`,
  `todo`, a removed case, title or `expect`, an added weak matcher (`toBeGreaterThan...`,
  `toContain`, `toMatchObject`, `.not`, `expect.any`) in these three files, moving the slow work
  into a hook with a larger limit; in `src` and `tools`, a sleep, a delay, a retry or a
  statement or lock timeout. **Waiting in vitest:** await the promise of the event itself; if
  polling is unavoidable, `vi.waitFor(fn)` or `expect.poll(fn)` with their defaults only.
- **A product bug** is repaired in the product with a test and named in the report. If the repair
  reaches staff sign-in, staff permissions or tenant-isolation code (`packages/server-admin/src/auth`,
  `gate.ts`, `staff-roles.ts`, `staff-rules.ts`, `audit.ts`, `procedures/base.ts`,
  `procedures/support.ts`, `packages/db/src`, `packages/server/src/auth`), say so in the report:
  the review of this step is then the independent review of `docs/REQUIREMENTS.md` section 12.
- Rule 14 of `autobuild/RULES.md` (existing code first): no generic code is expected; add no
  dependency, and say so in the report.

## Read

- The three test files (the named cases, their hooks and helpers at the top)
- `packages/db/src/queue.ts` lines 70 to 90 and 1290 to 1350 (`stats()`); `tools/db/global-setup.mjs`
- `packages/server-admin/src/procedures/jobs.ts`, then only the procedures your timing points at
- `autobuild/steps/tfx2-proof.mjs` lines 1 to 30 (how the proofs and guards work)

## Owns

- The three test files; helpers next to them (`packages/server-admin/test/**`, a new
  `packages/db/test/queue*.test.ts`)
- For a real cause there only: `packages/server-admin/src/**`, `packages/db/src/queue.ts`,
  `packages/db/src/testing.ts`, `packages/jobs/src/**` (with tests), `packages/server/src/**`
  (product bug only), `tools/db/global-setup.mjs` (with `tools/db/global-setup.test.ts`)
- `docs/DECISIONS.md`: lines `- TFX2S01: …` at the very end, one per choice you made

## Do not change

- Config and environment files (`vitest.config.ts`, `.env.*`, `package.json`),
  `autobuild/steps/tfx2-proof.mjs`; frozen contract files (`packages/*/test/contract/**`,
  `docs/contracts/**`); migrations; `packages/server/test/**` and `packages/formula/**` (the
  tests of TFX2S02 and TFX2S03); the shared documents; no new screen (rule 16).

## Interfaces

- Consumes and keeps: `Queue.stats()` and its `QueueOverview` shape, `scratchQueue`, every staff
  procedure's input and output.
- Provides: for TFX2S05, in your report, one sentence per key on the cause and the repair.

## Done when

- `pnpm verify` exits 0.
- Each key: the failure shown on the old code (command, runs, failures, message), or not
  reproduced in 100 runs under load and the test file left unchanged.
- `node autobuild/steps/tfx2-proof.mjs proof nrd --load -- pnpm test packages/server-admin/test/overrides/no-record-data.test.ts`,
  `… proof queue-stats --load -- pnpm test packages/db/test/queue-tables.test.ts` and
  `… proof jobs-overview --load --skipped 4 -- pnpm test packages/server-admin/test/jobs.test.ts`
  each print `20 runs in a row passed under load`.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S01 && … loosen TFX2S01 && … kept TFX2S01 && … report TFX2S01` exits 0.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0.
- `autobuild/reports/TFX2S01.md` has, for each key `no-record-data`, `queue-stats`,
  `jobs-overview`, lines that start exactly so (the `report` guard reads them):
  `Reproduced <key>: natural|forced|no`, `Cause <key>: <one sentence>` (when reproduced),
  `Product bug <key>: yes, <what and where>|no`, `Proof <key>: <the proof's summary line>`,
  `Not reproduced <key>: <command with --runs 100 --load>, <what it printed>` (when `no`);
  plus `Generalises: yes|no` (yes when the cause is a rule every test on the shared database
  should follow), what `main` did, and whether sign-in, permissions or isolation code changed.

## For the reviewer

You did not see this work. Put the old version of each changed file back
(`git show <step base>:<file> > <file>`; the base is the parent of the commit `TFX2S01: …`), run
the reproduction the report gives and confirm it fails as the report says; restore the step's
version; run one 20-run proof above once more. Judge each change: does it remove the race, or
only make it rarer or hide it? Confirm no assertion proves less than before.

## Out of scope

- The tests of TFX2S02 and TFX2S03; any other flaky test (name it for the chain session).
