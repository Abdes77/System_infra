# TOBS06 · Documents: what Sentry receives (runbook, architecture, threat model, the owner's check)

## Outcome

The documents describe what is now built. The owner should know what an issue in Sentry holds,
what it can still hold, and where to look for what it does not hold. These are shared documents:
you **add** lines, a section and one cell's text. No line another track wrote is removed
(`autobuild/CHAIN.md`, rule 4). Check 1 fails on any removed or changed line in
`docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` or `docs/HUMAN_TODO.md`. Take every name from the code
as it now is. Where the code differs from this brief, the code wins; say so in the report.

**1. `docs/RUNBOOK.md`, section `## Where the error reports are`.** Add one paragraph at the end
of the section, before the next `## `. It starts with `What Sentry receives (track TOBS):`. In
plain words for the owner, it says:

- **Which errors are sent:**
  - a request that ends in a 500 in the client API or in the admin API, including errors inside
    procedures;
  - a failed drain or failed sweep job of the cron routes;
  - a job that failed on its last attempt, in the client worker, the staff worker and the cron
    drains;
  - an unhandled rejection or uncaught exception in a worker.
- **What each event holds:**
  - the error's type;
  - the stack frames, oldest first, the frame that threw last; frames outside `node_modules` and
    Node's internals are marked `in_app`;
  - the `release`: the commit, from `VERCEL_GIT_COMMIT_SHA`; it is absent on the worker hosts;
  - the `environment`;
  - the tag `requestId`: the request id, the queue job's id, or the worker's id.
- **The message, stated truthfully:**
  - For a background error the message is withheld: only the job or route name, the code and a
    count.
  - For an API error the message is kept with addresses, tokens, keys and the query values of
    URLs removed. An unmapped error that quotes a request value can still carry that value
    (`docs/DECISIONS.md`, TOBS01).
- **What it never holds:** `server_name`, the raw stack text, a tenant id in a background report.
- **The quota guard:** at most one report per job or route and code per 10 minutes per process.
  A failing sweep job is one report per call, with the number of tenants.
- **What is not sent, and where to look instead:**
  - errors a handler answered (4xx);
  - a worker's own queue or database errors: see the worker's log lines and the heartbeat ("When
    the scheduled job stops");
  - jobs that expired: see `jobs.failures` in the staff app.
- **How to check it:** `SENTRY_DSN=<dsn> pnpm test:live sentry` (`docs/HUMAN_TODO.md` item 9.3).

**2. `docs/ARCHITECTURE.md`.** Add a new section at the very end,
`## 22. Error reports to Sentry (track TOBS)`. If `## 22.` exists by then, take the next free
number. Write it in the style of section 21. It covers:

- **The reporter**, `packages/server/src/middleware/report.ts`. `envelopeOf` builds the envelope
  itself, with no SDK and no dependency. It sends:
  - `exception.values[0]`, holding `stacktrace.frames`. The frames come from the lines after the
    message header; the section says which lines count, the order, `in_app`, the 50-frame cap,
    and that unparsable lines are skipped;
  - query values removed from text and paths;
  - `release` from `VERCEL_GIT_COMMIT_SHA`;
  - no `server_name` and no `extra.stack`.
- **Who calls it:**
  - `createApp`: `onError` and the oRPC interceptor of `rpcStage`;
  - `createAdminApp`: the console line then `reportError`, in `onError` and in its oRPC
    interceptor;
  - both cron routes: `CronRouteOptions.report`, grouping per job and code, `settleReports`
    before answering;
  - the job runner, through `configureJobs({ scrub, report })`, which `registerServerJobs` and
    `registerStaffJobs` set: it reports on `lastAttempt` only and does not wait;
  - `stopOnSignal`: it stops claiming, waits up to 2 seconds, then exits.
- **The rule for background reports:**
  - `reportableError(error, message)` keeps the name and the frame lines and replaces the message;
  - `throttledReport` allows one report per key per 10 minutes;
  - why: `withholdJobMessage`, T02A attack 5.
- **What is deliberately not reported, and why.**
- **The tests that hold it:**
  - the six new test files;
  - the two T02A attack-5 cases in `packages/server/test/isolation/queue.test.ts`;
  - `pnpm test:live sentry`.

**3. `docs/THREAT_MODEL.md`, the row `| Secrets in logs and error reports (not in the inventory)
|`.** In its third cell, after `no secret printed by design`, add:

> ; background reports to Sentry keep only the error's name and frames (`reportableError`,
> proved by the T02A attack-5 cases in `packages/server/test/isolation/queue.test.ts` and
> `job-report.test.ts`); URL query values are removed from reports

Leave the rest of the row as it is, including `F-12, F-13`. The row stays one line.

**4. `docs/HUMAN_TODO.md`, item 9.3** ("Error reports reach Sentry"). Add one sub-item after its
last `- Confirm:` line. Use the same indentation (`   - `) and wrap it like the lines around it:

> (from TOBS) Confirm: an issue shows the stack frames of our code (file and line, the frame that
> threw at the bottom) and the release (the commit). From a machine with the DSN,
> `SENTRY_DSN=<dsn> pnpm test:live sentry` sends one test event.

**5. `docs/BUILD_REPORT.md`.** In the section `## Final build, track TOBS`, set the row
`| TOBS06 | … |` of the step table to `done`. The row must end in `| done |`. Change nothing else
in that file.

## Read

- `docs/RUNBOOK.md`: the section `## Where the error reports are` and the heading of "When the
  scheduled job stops"
- `docs/ARCHITECTURE.md`: section `## 21.`, for the style
- `docs/THREAT_MODEL.md`: line 97
- `docs/HUMAN_TODO.md`: lines 420 to 432
- `docs/BUILD_REPORT.md`: the TOBS section
- `docs/DECISIONS.md`: the `- TOBS0…` lines
- The code as built:
  - `packages/server/src/middleware/report.ts`;
  - `packages/jobs/src/report.ts`, `registry.ts`, `run.ts` and `worker.ts` (where they report);
  - `packages/server/src/routes/cron.ts`;
  - `packages/server-admin/src/app.ts`.
- `autobuild/reports/TOBS01.md` to `TOBS05.md`: the "Deviations"

Rule 14 does not come into play: no code is written.

## Owns

- `docs/RUNBOOK.md`: the added paragraph
- `docs/ARCHITECTURE.md`: the new section
- `docs/THREAT_MODEL.md`: the cell text above
- `docs/HUMAN_TODO.md`: the one sub-item
- `docs/BUILD_REPORT.md`: the TOBS06 row
- `docs/DECISIONS.md`: a `- TOBS06:` line at the end, only if you decided something

## Do not change

- Everything under `packages/`, `apps/`, `tools/`, `e2e/` and `templates/`.
- `docs/contracts/**`, `docs/security/**` and `docs/acceptance/**`.
- `.env*`, `THIRD_PARTY.md`, `CLAUDE.md` and `docs/README.md`.

## Interfaces

- Consumes: the code of TOBS01 to TOBS04 and the reports.
- Provides: the documents the owner and later tracks read.

## Done when

Print each check with `node -e 'console.log(require("./autobuild/plan.json").steps[5].checks[<i>])' | sh`.

- `pnpm verify` exits 0
- Check 1: nothing removed or changed in the three documents since the plan commit
- Check 2: the runbook section holds:
  - `What Sentry receives (track TOBS)`, `stack frames`, `oldest`, `in_app`;
  - `VERCEL_GIT_COMMIT_SHA`, `server_name`, `withheld`, `staff worker`, `cron`;
  - `10 minutes`, `quote` and `pnpm test:live sentry`.
- Check 3: the ARCHITECTURE section holds:
  - `packages/server/src/middleware/report.ts`, `stacktrace`, `reportableError`;
  - `throttledReport`, `settleReports`, `configureJobs`, `VERCEL_GIT_COMMIT_SHA`;
  - `lastAttempt`, `createAdminApp`, `interceptor` and `cron`.
- Check 4: the `(from TOBS)` line with `pnpm test:live sentry` is in item 9.3
- Check 5: the threat-model row keeps its old text, names `reportableError` and keeps `F-12, F-13`
- Check 6: the TOBS06 row is `done`
- Check 7: `node tools/checks/runbook.mjs` exits 0

## Out of scope

- `docs/HOWTO.md`: no new recipe. A new process wires the reporter the way `one-reporter.test.ts`
  demands, and its failure message names the file.
- Any change of code or test.
