# TDEPS06 · Acceptance of track TDEP

## Outcome

The track's acceptance commands pass on this machine, `autobuild/kpi.json` holds the KDEP1
reading and fresh K1 and K2 readings (sign-in host rules changed, so both run again), and
`docs/BUILD_REPORT.md` says what the track did, what was measured and what is left to others.
This step repairs nothing: the code and documents of TDEPS01 to TDEPS05 are not yours to change.

**1. Run** these, one at a time, and note each result (exit code, the date, the numbers):

- `pg_ctlcluster 16 main start`; then `pnpm verify`
- `pnpm check:deploy-build -- --kpi` (writes KDEP1; read it back from `autobuild/kpi.json`)
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`
- `pnpm kpi:k1 --gate`, then `pnpm kpi:k2 --gate`, then `pnpm test:e2e > .tmp/tdep-e2e.log 2>&1`
  (about 35 minutes): each in the background, waiting for it before the next (never two at once;
  a shell call waits at most ten minutes). Stop what you start. The gate runs them again after
  your report (its checks come after the report; that double run is the plan's accepted cost).

If a command fails: change nothing, report `STATUS: BLOCKED` with the command and the last thirty
lines of its output. Never weaken a test or a check.

**2. Write** the section `## Final build, track TDEP` at the very end of `docs/BUILD_REPORT.md`, in
the shape of the section `## Final build, track TFX2`:

- one paragraph: what was wrong (a plain Vercel deploy failed with `FUNCTION_INVOCATION_FAILED`
  because the workspace packages export `.ts`; a test on `*.vercel.app` could not have both domains
  there; Hobby has no every-minute cron), what changed (each function bundled by the buildCommand
  through `tools/build/functions.mjs`, proven by `pnpm check:deploy-build` inside `pnpm verify`;
  `CRON_MODE=external` for plans without the cron; the test hosting mode `DEPLOY_MODE=test`, refused
  in production configuration, reviewed independently by TDEPS04; the runbook sections of
  TDEPS05), and that nothing changes for people using the app;
- the step table (`| Step | Title | Status |`, TDEPS01 to TDEPS06, titles from
  `autobuild/plan.json`; each status from that step's report: `done`, or `blocked` with one
  sentence why; TDEPS06 `this step`);
- a table `| Command | Result |` with each command of 1;
- the readings, one line each, from `autobuild/kpi.json`: `Built functions (KDEP1 reading): …`,
  `Isolation (K1 reading): …`, `Permission matrix (K2 reading): …`, and the browser suite's count
  of passed tests from `.tmp/tdep-e2e.log`;
- `Independent review (TDEPS04): ` with the `Findings:` line of `autobuild/reports/TDEPS04.md`;
- a paragraph that starts `Not verified`: a real Vercel deployment of the committed repository (no
  deploy is run by the build; `docs/HUMAN_TODO.md` items 6.TDEP-1, 6.TDEP-2, 11.TDEP-1), GitHub's
  checks of the pull request;
- a paragraph `Left to the chain session`: the Fable-owed rows TDEPS05 added to
  `autobuild/FABLE_OWED.md`; that tracks adding a hosted app (T20A/T20B, `apps/portal`) must use
  `server/hosted.ts` and the function build; and every item of the "For the chain session" lists
  of the reports of TDEPS01 to TDEPS05 and their reviews.

In tables and lines the first cell or word is never a bare suite, KPI or requirement id (`verify`,
`test:e2e`, `K1`, `KDEP1`, `QDEP.1`): write the command or the words in full. The report check
takes the first row that starts with such an id.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md` ("KPIs"); `autobuild/plan.json` (titles)
- `autobuild/reports/TDEPS01.md` to `TDEPS05.md` and their `.review.md` files: status, deviations,
  "For the chain session"
- `docs/BUILD_REPORT.md` from `## Final build, track TFX2` to the end (the shape)
- `autobuild/kpi.json` entries KDEP1, K1, K2 after the runs

## Owns

- `docs/BUILD_REPORT.md` (the new section at the very end only)
- `docs/DECISIONS.md`: a line `- TDEPS06: …` at the very end, only if you decided something
- `autobuild/kpi.json` and `docs/KPI_LOG.md` are written by the measuring commands themselves

## Do not change

- Everything under `packages/`, `apps/`, `tools/`, `e2e/`, `templates/`; `docs/contracts/**`,
  `docs/security/**`, `docs/acceptance/**` (run no `pnpm accept:run`); `docs/RUNBOOK.md`,
  `docs/HUMAN_TODO.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `autobuild/FABLE_OWED.md`.

## Interfaces

- Consumes: `pnpm check:deploy-build -- --kpi` (TDEPS02), the reports of TDEPS01 to TDEPS05.
- Provides: the KDEP1, K1, K2 readings and the build report section the chain session reads.

## Done when

- `pnpm verify` exits 0.
- `pnpm check:deploy-build -- --kpi` exits 0; `autobuild/kpi.json` holds `KDEP1` with `pass: true`, value at least 2.
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0.
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `pnpm test:e2e` exit 0, the browser suite with at
  least the `minPassed` of `tools/accept/suites.json` (suite `test:e2e`) passed.
- `docs/BUILD_REPORT.md` ends with `## Final build, track TDEP` holding the step table (TDEPS05's real
  status), the command table, the readings, `Not verified` and `Left to the chain session`.

## Out of scope

- Repairs of any kind; documents other than the build report section.
