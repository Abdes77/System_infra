# TOBS05 · Acceptance of track TOBS

## Outcome

The track's acceptance commands pass on this machine. `docs/BUILD_REPORT.md` then says what the
track did, what was measured and what is left to others. This step repairs nothing: the code of
TOBS01 to TOBS04 was reviewed independently and is not yours to change.

**1. Run** the commands under "Done when", one at a time, and note each result.

- If a test file fails, run that file once more alone.
- If it passes the second time, it is a flake: note it under "Left to the chain session" and go
  on.
- If it fails again, change nothing and report `STATUS: BLOCKED` with the command and the last
  thirty lines of its output.
- Never weaken a test or a check.

**Do not run `pnpm test:e2e` yourself.** The gate runs it after you (check 9 of this step), and
the track's closing runs it again.

**2. Write** the section `## Final build, track TOBS` at the very end of `docs/BUILD_REPORT.md`.
Use the shape of the section `## Final build, track TCI`. It holds:

- **One paragraph** on three things:
  - What was wrong: error reports reached the owner's Sentry project with the stack only as text
    in `extra.stack`, so Sentry showed no stack frames. The admin API (its `onError` and its oRPC
    handler), the cron routes, the job runs and the workers' stray errors did not report, or
    reported only to the console.
  - What changed:
    - The envelope carries stack frames, oldest first and with `in_app`, and the release from
      `VERCEL_GIT_COMMIT_SHA`.
    - URLs lose their query values.
    - The reporter still builds the envelope itself, without the Sentry SDK.
    - Every process reports through the one reporter.
    - Background reports keep the error's name and frames, withhold its message, and are sent at
      most once per job or route and code per 10 minutes.
  - That nothing visible in the app changed.
- **The step table** (`| Step | Title | Status |`): one row per step, `| TOBS01 |` to
  `| TOBS06 |`, with titles from `autobuild/plan.json`. TOBS06 runs after this step, so its status
  is `not run yet`; TOBS06 sets it.
- **A table `| Command | Result |`**: each acceptance command with its exit code and the date. The
  row of `pnpm test:e2e` says "run by the gate of TOBS05 and at closing".
- **The track measure, on this exact line:**
  `Error paths that report through the one reporter: <n> of 6`. The six paths are the client API,
  the admin API, the cron route, a job run under `registerServerJobs`, one under
  `registerStaffJobs`, and a stray worker error. Read `<n>` from the six test files named in the
  KPI `KOBS` of `autobuild/plan.json` and their results in command 1.
- **The isolation reading:** `Isolation (K1 reading, pnpm kpi:k1 --gate): <n> leaks over <n>
  cases`, from `autobuild/kpi.json`. Say that K2 to K8 keep `main`'s readings.
- **A paragraph that starts `Not verified`**, covering:
  - an event in the real Sentry project: this machine has no DSN and cannot reach Sentry; the
    owner runs `pnpm test:live sentry` with `SENTRY_DSN` (`docs/HUMAN_TODO.md` item 9.3, after
    TOBS06);
  - the `release` on hosts outside Vercel: the workers send none;
  - GitHub's checks of the pull request.
- **A paragraph `Left to the chain session`**, covering:
  - every item of the lists "For the chain session" in the reports of TOBS01 to TOBS04 and their
    reviews;
  - any flake;
  - this gap, in these words: the guard against a Sentry SDK dependency and against a DSN in the
    tree runs only in this track's gates; a permanent check in `pnpm check` (a `tools/checks`
    file) is left to the chain session. Keep the words `a permanent check` in lower case.

Do not start the first cell or the first word of a table row or line with a bare suite, KPI or
requirement id (`verify`, `test:e2e`, `K1`, `QOBS.1`). Write the command or the words in full: the
report check takes the first row that starts with such an id.

## Read

- `autobuild/SPEC.md`
- `autobuild/plan.json`: titles, the KPIs, the checks of this step
- `autobuild/reports/TOBS01.md` to `TOBS04.md` and their `.review.md` files: status, deviations,
  the lists "For the chain session"
- `docs/BUILD_REPORT.md` from `## Final build, track TCI` to the next `## ` heading, and its last
  20 lines

Rule 14 does not come into play: no code is written.

## Owns

- `docs/BUILD_REPORT.md`: the new section at the end
- `autobuild/kpi.json`: written by `pnpm kpi:k1 --gate` itself
- `docs/DECISIONS.md`: a `- TOBS05:` line at the end, only if you decided something

## Do not change

- Everything under `packages/`, `apps/`, `tools/`, `e2e/` and `templates/`.
- `docs/contracts/**`, `docs/security/**` and `docs/acceptance/**`.
- `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`, `docs/THREAT_MODEL.md` and
  `docs/HUMAN_TODO.md` (TOBS06).
- `.env*`, `THIRD_PARTY.md`.

## Interfaces

- Consumes: everything the track built.
- Provides: the section the pull request is written from, and in your report the list "For the
  chain session".

## Done when

Before the commands, run `pg_ctlcluster 16 main start`. Stop every server you start.

- `pnpm verify` exits 0
- Command 1 passes:
  `node -e 'console.log(require("./autobuild/plan.json").steps[4].checks[0].cmd)' | sh`
  It runs the six new test files and the suites around them.
- Checks 2 to 7 of this step pass. Print each the same way (`checks[1]` to `checks[6]`):
  - the envelope check;
  - the `reportableError` and throttle check;
  - the guards against a Sentry SDK dependency and a DSN in the tree;
  - `node tools/checks/frozen.mjs --reviewed`;
  - `node tools/checks/e2e-gate.mjs --reviewed`.
- `pnpm kpi:k1 --gate` exits 0
- `SENTRY_DSN= pnpm test:live sentry` ends without a failure (the case is skipped)
- `docs/BUILD_REPORT.md` ends with `## Final build, track TOBS`. That section holds:
  - the line `Error paths that report through the one reporter: <n> of 6`;
  - one row per step;
  - the words `stack frames`, `VERCEL_GIT_COMMIT_SHA`, `Not verified`, `Left to the chain
    session`, `pnpm test:e2e`, `pnpm test:live sentry`, `pnpm kpi:k1 --gate` and `a permanent
    check` (check 10).
- `git status --short` shows only paths under "Owns" and your report.

## Out of scope

- `pnpm test:e2e`: the gate runs it.
- The merge of `main`, the pull request and GitHub's checks: the track session does them.
- The documents (TOBS06).
