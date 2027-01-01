# TIMPFBS08: Acceptance and documents

## Outcome
The acceptance commands pass on the finished code, the KPIs are read and recorded, and the documents describe
what was built.

## Read
- `autobuild/SPEC.md`; `autobuild/reports/TIMPFBS01.md` to `TIMPFBS07.md` (`autobuild/reports/`);
  `packages/server/src/kept-files/*.ts`.
- `docs/ARCHITECTURE.md`, "24. Records, second pass": the part on files ("**Cleaning up.**" to "### 24.10");
  `docs/HOWTO.md`, "Store a file of a new kind"; `docs/BUILD_REPORT.md`, "## Final build, track T17P" (the form);
  the last ten lines of `docs/KPI_LOG.md` and of `docs/DECISIONS.md`.

## Owns
- Added lines in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` and
  `docs/KPI_LOG.md`; what the tools write (`docs/acceptance/`, `autobuild/kpi.json`).

## Do not change
Product code, tests, tools. A failing command is `STATUS: BLOCKED` with its output, not a repair here.

## Commands
In turn, never two at once: the documents first, then
1. `pnpm test packages/server/test/kept-files` (KTIMPFB2, and KTIMPFB1 with it: the test prints seed and counts),
2. `pnpm kpi:k1 --gate`, 3. `pnpm accept:run --only check:selftest --strict`, 4. `pnpm verify` whole (below).

The spec names `pnpm accept:run --only verify,check:selftest --strict`. Its `verify` stops at 1,000 s and takes longer on this
machine with every test passing, so the gate runs the same phases and every test file in two halves
(`autobuild/verify-split.mjs`); you need not run those. No limit is raised, nothing is skipped. The gate then writes
KTIMPFB1 and KTIMPFB2 from the halves' report into `autobuild/kpi.json` (`timpfb-checks.mjs kpi`); you do not.

## Documents
- **ARCHITECTURE**, in the files part before "### 24.10", a paragraph "**Files kept for a job.**": the kind `intake_file`; each of
  `keepBytes`, `scanKept`, `releaseForAttach`, `takeBack`, `dropKept`, `storageLeft`, `fetchLink` with its promise; the
  order of row, bytes and status and why; the sign `takeBack` uses; that `files.sweep` does not clean this kind, its caller
  does; nothing calls them yet; the tests.
- **HOWTO**, "Attach a file from a job", after "Store a file of a new kind": the calls in order with short code, where a
  transaction must not be open, what to do on each refusal and after a failed save (`takeBack`, `dropKept`), that a new
  importer must be added to the pinned list with a review, and that `fetchLink` takes only a link a platform's answer gave, on a
  host that is a constant of the caller's code: an address found in a record, a cell or a file is never passed to it (P20).
- **BUILD_REPORT**, at the end, "## Final build, track TIMPFB": what it adds, that nothing changes for people using the app, steps,
  commands with results, measures (K1, KTIMPFB1, KTIMPFB2), not verified.
- **DECISIONS**, at the end: one line each, starting `- TIMPFBS08`, for the defaults P19, P20 and P23, the folder's name, and the deviations the
  reports name that have no line yet.
- **KPI_LOG**: three rows written by hand, step column `TIMPFBS08`, for K1, KTIMPFB1 and KTIMPFB2, with the readings of your runs.
  The rows the tools write carry other step ids and do not count.
- Facts come from the code and the runs. Numbers you did not see are not written.

## Rules of this step
- Shared documents: added lines only.
- First `pg_ctlcluster 16 main start`. One command may wait about ten minutes at most. Stop only
  processes you started.
- **Full verify.** Run last, in the background, when nothing under `packages/` changes any more (it takes 1,150
  to 1,370 s here), exactly so: `mkdir -p .tmp && { echo "start $(date +%s)"; pnpm verify; echo "exit $?"; } >
  .tmp/verify-TIMPFBS08.log 2>&1`. Wait for it in turns; run no other vitest and change no file meanwhile. Report
  `Verify: exit 0 in <seconds> s` only when the log ends in `exit 0`. The gate reads that line and the
  log, and refuses a log older than a changed file under `packages/`.
- A test that fails: caused by this track, repair it. Otherwise run its file alone, then the whole verify
  again, at most twice; still failing: `STATUS: BLOCKED` with the logs. Nothing is excused, skipped or loosened.
- **Reviewer:** if you change anything under `packages/`, run the full verify again into the same log and bring
  the line up to date. If not, do not run it.

## Done when
- The commands above exit 0.
- The five documents hold the additions; `node autobuild/steps/timpfb-checks.mjs docs` and `… scope` exit 0.
- `node autobuild/steps/timpfb-checks.mjs kpi-log` exits 0.
- The full verify ran after the last document was written.
- The report has `K1:`, `KTIMPFB1:`, `KTIMPFB2:`, `Verify: exit 0` and `Not verified:`.
- The report has `Deploy: nothing` and `Deleted files:` with what
  `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints ("none" when empty), for the ready message.

## Out of scope
Closing: archive, merging `main`, the closing `pnpm verify` and `pnpm test:e2e`, the `--reviewed` checks,
`autobuild/FABLE_OWED.md` and the ready message are the orchestrator's after `finish`.
