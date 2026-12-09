# TOBS04 · Acceptance of track TOBS

## Outcome

The track's acceptance commands pass on this machine and `docs/BUILD_REPORT.md` says what the
track did, what was measured and what is left to others. This step repairs nothing: the code of
TOBS01 to TOBS03 was reviewed independently and is not yours to change.

**1. Run** the commands under "Done when", one at a time, and note each result. If one fails, for
a reason inside or outside this track (a browser test, a check): change nothing, report
`STATUS: BLOCKED` with the command and the last thirty lines of its output. Never weaken a test or
a check.

**2. Write** the section `## Final build, track TOBS` at the very end of `docs/BUILD_REPORT.md`,
in the shape of the section `## Final build, track TCI`:

- one paragraph: what was wrong (error reports reached the owner's Sentry project, but with the
  stack only as text in `extra.stack`, so Sentry showed no stack frames; the admin API, the cron
  routes, the job runs and the workers' stray errors did not report at all, or only to the
  console), what changed (the envelope carries stack frames, oldest first with `in_app`, and the
  release from `VERCEL_GIT_COMMIT_SHA`, still built by the reporter itself without the Sentry
  SDK; every process reports through the one reporter; background reports keep the error's name
  and frames and withhold its message), and that nothing visible in the app changed;
- the step table (`| Step | Title | Status |`, TOBS01 to TOBS05, titles from
  `autobuild/plan.json`); TOBS05 runs after this step, so its status is `not run yet`;
- a table `| Command | Result |`: each acceptance command, its exit code, the date, and for the
  browser suite the count of passed tests;
- the track measure, one line: `Error paths that report through the one reporter: <n> of 6`
  (client API, admin API, cron route, a job run under `registerServerJobs`, one under
  `registerStaffJobs`, a stray worker error), read from the test files named in the KPI `KOBS` of
  `autobuild/plan.json` and their results in command 1; add that `autobuild/kpi.json` is not
  written and K1 to K8 keep `main`'s readings (no tenant table, procedure, migration or screen
  changed);
- a paragraph that starts `Not verified`: an event in the real Sentry project (this machine has
  no DSN and cannot reach Sentry; the owner runs `pnpm test:live sentry` with `SENTRY_DSN`, item
  9.3 of `docs/HUMAN_TODO.md` after TOBS05); the `release` on hosts outside Vercel (the workers
  send none); GitHub's checks of the pull request;
- a paragraph `Left to the chain session`: every item of the lists "For the chain session" in the
  reports of TOBS01 to TOBS03 and their reviews, or "nothing".

The words `stack frames`, `VERCEL_GIT_COMMIT_SHA`, `pnpm test:e2e` and `pnpm test:live sentry`
appear in the section. In your tables and lines the first cell or word is never a bare suite, KPI
or requirement id (`verify`, `test:e2e`, `K1`, `QOBS.1`): write the command or the words in full.
The report check takes the first row that starts with such an id.

## Read

- `autobuild/SPEC.md`; `autobuild/plan.json` (titles, the KPI `KOBS`, the checks of this step)
- `autobuild/reports/TOBS01.md` to `TOBS03.md` and their `.review.md` files: status, deviations,
  the lists "For the chain session"
- `docs/BUILD_REPORT.md` from the line `## Final build, track TCI` to the next `## ` heading (the
  shape), and its last 20 lines

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Owns

- `docs/BUILD_REPORT.md` (the new section at the end only)
- `docs/DECISIONS.md`: a line `- TOBS04: …` at the very end, only if you decided something

## Do not change

- Everything under `packages/`, `apps/`, `tools/`, `e2e/`, `templates/`; `docs/contracts/**`;
  `docs/security/**`; `docs/acceptance/**` (run no `pnpm accept:run`; `main`'s entries stay);
  `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`, `docs/HUMAN_TODO.md` (TOBS05);
  `.env.example`, `THIRD_PARTY.md`.

## Interfaces

- Consumes: everything the track built.
- Provides: the section the track's pull request is written from, and in your report the list
  "For the chain session".

## Done when

Before the commands: `pg_ctlcluster 16 main start`. The gate runs every command below again, the
browser suite included. The browser suite takes up to half an hour: start it first, in the
background, `mkdir -p .tmp && (pnpm test:e2e > .tmp/tobs-e2e.log 2>&1; echo "exit=$?" >> .tmp/tobs-e2e.log) &`,
and wait for it with
`timeout 540 sh -c 'until grep -q "^exit=" .tmp/tobs-e2e.log; do sleep 20; done'`, repeated until
it returns 0. Run nothing else that starts servers until it has ended; never `playwright install`;
stop every server you started.

- `pnpm verify` exits 0
- `pnpm test:e2e` exits 0 with at least as many passed tests as `minPassed` of `test:e2e` in
  `tools/accept/suites.json` and no failed, flaky, skipped or not-run test
- `pnpm test packages/server/test/request-path packages/server/test/security/F-12-scrub.test.ts packages/server/test/background packages/jobs/test packages/server-admin/test/report packages/server-admin/test/gate`
  passes (command 1)
- The envelope check and the `reportableError` check pass (checks 2 and 3 of this step:
  `node -e 'console.log(require("./autobuild/plan.json").steps[3].checks[1])' | sh`, and
  `checks[2]` the same way)
- No `@sentry/` dependency and no DSN in the tree (checks 4 and 5)
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0
- `pnpm test:live sentry` without `SENTRY_DSN` ends without a failure (skipped)
- `docs/BUILD_REPORT.md` ends with the section `## Final build, track TOBS` holding the words
  above; `git status --short` shows only paths under "Owns" and your report, and the report gives
  each command with its result

## Out of scope

- The merge of `main`, the pull request, a second run of the suites after the merge and GitHub's
  checks: the track session does them after this step (`autobuild/CHAIN.md`).
- The documents that describe what is built (runbook, architecture, the owner's check): TOBS05.
- K1 to K8: the track touches no tenant table, procedure, migration, list or screen; `main`'s
  readings stand.
