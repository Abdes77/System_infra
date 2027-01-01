# TSCH2S09b · Acceptance run of the track

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

The track's readings against "A track is finished when" of `autobuild/CHAIN.md` and every KPI of `autobuild/SPEC.md` are
measured once on this branch and recorded. This step repairs nothing: every code and test path is protected. When a reading
fails, your report starts `STATUS: BLOCKED` and names the failing command and its output; a security cause (isolation,
permission, token, migration) also becomes an open finding in `docs/security/findings.json` with its `docs/HUMAN_TODO.md`
item (ids from the next free one after `F-3732`, at most `F-3739`, and `12.37xx` alike, `autobuild/steps/TSCH2-common.md`), and a flake outside the track a line in
`autobuild/FINDINGS.md` (id `TSCH2-09b-<n>`). Never raise a limit, drop a suite or loosen a
test (`autobuild/CHAIN.md`, "Room in the acceptance time budget", "Keep going").

First make the history whole: `git fetch -q origin main`, and if `git rev-parse --is-shallow-repository` says `true`, `git
fetch -q --unshallow origin` (a shallow clone makes `frozen.mjs --reviewed` and the diffs below fail; TDSN close in
`autobuild/FINDINGS.md`). Then, **one after the other, never two at once** (they share the test database):

1. **The full `pnpm verify`**, once, to its end, in the background, as `autobuild/steps/TSCH2-common.md` says, with the line
   `Verify: exit 0 in <s> s` and the number of files and tests. It is run directly and not as the suite `verify` of
   `accept:run`: that suite is stopped at 1,000 s, which this machine passes by time alone; the limit stays as it is, the wall
   time is recorded against it and a run over it is a line in `autobuild/FINDINGS.md`. A red run is not a pass.
2. `K4_STEP=TSCH2S09b pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4
   --strict` in the background (the browser suite alone takes about 35 minutes). It writes `docs/acceptance/suites.json`; the gate
   reads those entries (each `pass`, recorded after the last commit that changed code or a test) and does not run it again, so run
   it exactly once and after your last change of anything but documents. A suite that was stopped by its time limit alone is run
   once more, by itself (`--only <id>`; owner, "Keep going"), and gets a line in `autobuild/FINDINGS.md`. Record: K1 0 leaks with
   `schedule_calendars`, `schedule_offers`, the four `schedule.calendars.*` procedures and the job `schedule.calendars.sync`
   covered (name the `TSCH2 attack <n>` cases, 1 to 26); K2 100 %; K4 passes with tenant `3730`–`3733` (and any `373x` TSCH2S08b
   added), which the rehearsal holds back and applies under load (its detail names them); the wall times against their limits.
3. TSCH2-KS3 `pnpm test packages/server/test/schedule/ai-tools.test.ts`, TSCH2-KS4 `pnpm test
   packages/server/test/schedule/calendars.test.ts` and TSCH2-KS5 `pnpm test
   packages/server/test/schedule/booking-callers.test.ts` (one after the other).
4. `git diff --quiet origin/main...HEAD -- e2e` (no browser test added) and `git diff --quiet origin/main...HEAD -- apps
   ':!apps/admin/src/routes/connectors.tsx' packages/blocks packages/blocks-staff packages/ui packages/builder` (no new screen; the one file
   is main's own repair, taken over by TSCH2S09a).
5. The latest GitHub `e2e` run: `gh api "repos/Abdes77/System_infra/actions/runs?branch=main&per_page=5"` and its jobs;
   write what it says (or that GitHub started no jobs).
6. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema`; no finding of the track open at
   high.
7. As a reading, not a gate: on which model TSCH2S08a and TSCH2S08b ran (the line `Model:` of their reports) and the row of
   `autobuild/FABLE_OWED.md` of each that ran on Opus.
8. Each requirement of `autobuild/SPEC.md` (Q37.50 to Q37.58): one line naming the test or file that proves it; Q37.52, Q37.53,
   Q37.54 and Q37.58 also by `packages/server/test/schedule/calendars-flow.test.ts` (the whole flow, once per vendor); Q37.57 by
   the `TSCH2S07b` cases of `packages/server-admin/test/restore/swap.test.ts`.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A missed KPI target is
reported, not hidden, and does not stop the documents step (TSCH2S10 writes "not run" for what is missing).

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/CHAIN.md` "A track is finished when", "Room in the acceptance time budget", "Keep going"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options and the output file)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` and `docs/acceptance/suites.json` (as the measurements write them)
- `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only); `autobuild/FINDINGS.md` (dated lines)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`, `e2e/**`;
  `packages/server/src/**`, `packages/server-admin/src/**`, `packages/server/test/schedule/**`,
  `packages/server/test/inbox/**`, `packages/server/test/procedures/schedule-calendars.test.ts`,
  `packages/server/test/isolation/schedule.test.ts`, `packages/server-admin/test/restore/**`,
  `packages/scheduling/**`, `packages/db/migrations/**`, `packages/egress/src/**`, `templates/**`.

## Done when

- the full `pnpm verify` of item 1 ended with exit 0 and the report has the line `Verify: exit 0 in <s> s`
- the accept command of item 2 exited 0 once, and `docs/acceptance/suites.json` holds `pass` for its seven suites
- TSCH2-KS3, TSCH2-KS4 and TSCH2-KS5 pass; both diffs of item 4 are empty; `frozen.mjs --reviewed` and `findings.mjs --schema` exit 0
- the report has the readings of K1, K2, K4, TSCH2-KS3, TSCH2-KS4, TSCH2-KS5, the timings, the GitHub `e2e` run, the FABLE_OWED reading and the requirement lines; on any failed reading it starts `STATUS: BLOCKED`

## Out of scope

- The documents (TSCH2S10); merging `main` (the closing of the track session).

## For the reviewer

Check that every reading in the report and in `docs/KPI_LOG.md` is what the commands printed, that the acceptance run ran
once and its entries are the ones the gate reads, that no protected path changed, that a failure was reported BLOCKED rather
than hidden, and that the requirement lines name tests that exist and prove what they claim. A duplicate implementation of
existing code noticed on the way (owner, 15 December 2026) is a MUST finding: record it in your review report for the chain
session, since this step may not change code.

## Second run (23 December 2026)

The first run (`autobuild/logs/TSCH2S09.attempt1.md`) had every reading at target except `test:e2e`: one accessibility failure on the staff
page Connectors, repaired by TSCH2S09a. This is a complete new run: the gate reads only entries recorded after the last code change.
Add new rows to `docs/KPI_LOG.md`; keep the rows of the first run, the failed one too.
