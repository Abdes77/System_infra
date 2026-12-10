# TDEPS04 · Acceptance of track TDEP

## Outcome

The track's acceptance commands pass on this machine, `autobuild/kpi.json` holds the KDEP1
reading and fresh K1 and K2 readings (sign-in host rules changed, so both run again), and
`docs/BUILD_REPORT.md` says what the track did, what was measured and what is left to others.
This step repairs nothing: the code of TDEPS01 to TDEPS03 was reviewed and is not yours to change.

**1. Run** these, one at a time, and note each result (exit code, the date, the numbers):

- `pg_ctlcluster 16 main start` first; then `pnpm verify`
- `pnpm check:deploy-build -- --kpi` (writes KDEP1; read it back from `autobuild/kpi.json`)
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`
- `pnpm kpi:k1 --gate`, then `pnpm kpi:k2 --gate`, then `pnpm test:e2e > .tmp/tdep-e2e.log 2>&1`
  (about 35 minutes): each in the background, waiting for it before the next (never two at once;
  a shell call waits at most ten minutes). Stop what you start. The gate runs them again.

If a command fails: change nothing, report `STATUS: BLOCKED` with the command and the last thirty
lines of its output. Never weaken a test or a check.

**2. Write** the section `## Final build, track TDEP` at the very end of `docs/BUILD_REPORT.md`,
in the shape of the section `## Final build, track TFX2`:

- one paragraph: what was wrong (a plain Vercel deploy failed with `FUNCTION_INVOCATION_FAILED`
  because the workspace packages export `.ts`; a test on `*.vercel.app` could not have both
  domains there; Hobby has no every-minute cron), what changed (each function bundled at build
  time by `tools/build/functions.mjs`, proven by `pnpm check:deploy-build` inside `pnpm verify`;
  the test hosting mode `DEPLOY_MODE=test`, refused in production configuration and reviewed
  independently by TDEPS03; the runbook's drain mode by an external monitor), and that nothing
  changes for people using the app;
- the step table (`| Step | Title | Status |`, TDEPS01 to TDEPS05, titles from
  `autobuild/plan.json`; TDEPS05 runs after this step: write `not run yet (documents)`);
- a table `| Command | Result |` with each command of 1;
- the readings, one line each, from `autobuild/kpi.json`: `Built functions (KDEP1 reading): …`,
  `Isolation (K1 reading): …`, `Permission matrix (K2 reading): …`, and the browser suite's count
  of passed tests from `.tmp/tdep-e2e.log`;
- `Independent review (TDEPS03): ` with the findings line of `autobuild/reports/TDEPS03.md`;
- a paragraph that starts `Not verified`: a real Vercel deployment of the committed repository
  (no deploy is run by the build; the owner's test, `docs/HUMAN_TODO.md`), GitHub's checks of the
  pull request;
- a paragraph `Left to the chain session`: the reviews owed to Fable (the step reviews of TDEPS02
  and the independent review TDEPS03 ran on Opus by the owner's rule), and every item of the
  "For the chain session" lists of the reports of TDEPS01 to TDEPS03 and their reviews.

In your tables and lines the first cell or word is never a bare suite, KPI or requirement id
(`verify`, `test:e2e`, `K1`, `KDEP1`, `QDEP.1`): write the command or the words in full. The
report check takes the first row that starts with such an id.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md` ("KPIs"); `autobuild/plan.json` (titles)
- `autobuild/reports/TDEPS01.md` to `TDEPS03.md` and their `.review.md` files: status,
  deviations, "For the chain session"
- `docs/BUILD_REPORT.md` from the line `## Final build, track TFX2` to the end (the shape)
- `autobuild/kpi.json` entries KDEP1, K1, K2 after the runs

## Owns

- `docs/BUILD_REPORT.md` (the new section at the very end only)
- `docs/DECISIONS.md`: a line `- TDEPS04: …` at the very end, only if you decided something
- `autobuild/kpi.json` and `docs/KPI_LOG.md` are written by the measuring commands themselves

## Do not change

- Everything under `packages/`, `apps/`, `tools/`, `e2e/`, `templates/`; `docs/contracts/**`,
  `docs/security/**`, `docs/acceptance/**` (run no `pnpm accept:run`); `docs/RUNBOOK.md`,
  `docs/HUMAN_TODO.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md` (TDEPS05's).

## Interfaces

- Consumes: `pnpm check:deploy-build -- --kpi` (TDEPS01), the reports of TDEPS01 to TDEPS03.
- Provides: the KDEP1, K1, K2 readings and the build report section that TDEPS05 and the chain
  session read.

## Done when

- `pnpm verify` exits 0.
- `pnpm check:deploy-build -- --kpi` exits 0 and `autobuild/kpi.json` holds `KDEP1` with `pass: true`.
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0.
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `pnpm test:e2e` exit 0, the browser suite with at
  least the `minPassed` of `tools/accept/suites.json` (suite `test:e2e`) passed.
- `docs/BUILD_REPORT.md` ends with `## Final build, track TDEP` holding the step table, the
  command table, the readings, `Not verified` and `Left to the chain session`.

## Out of scope

- Repairs of any kind; the runbook, the launch checklist and the architecture (TDEPS05).
