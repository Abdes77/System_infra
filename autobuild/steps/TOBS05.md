# TOBS05 · Documents: what Sentry receives (runbook, architecture, the owner's check)

## Outcome

The documents describe what is now built, so the owner knows what an issue in Sentry holds and
where to look for what it does not hold. All three are shared documents: you **add** lines and a
section; no line another track wrote is changed or removed (`autobuild/CHAIN.md`, rule 4). Check 1
of this step fails on any removed or changed line in them.

**1. `docs/RUNBOOK.md`, section `## Where the error reports are`.** Add one paragraph at the end
of the section (before the next `## `), starting `What Sentry receives (track TOBS):`. In plain
words for the owner, it says:

- which errors are sent: a request that ends in a 500 in the client API and in the admin API
  (`admin.<domain>`); a failed drain or a failed sweep job of the cron routes (client and admin);
  a job that failed on its last attempt, in the client worker, the staff worker and the cron
  drains; an unhandled rejection or uncaught exception in a worker;
- what each event holds: the error's type, its message with addresses, tokens and keys scrubbed
  (for background errors the message is withheld: only the job name and the error code, never
  the text of the error), the stack frames (oldest first, the frame that threw last; frames
  outside `node_modules` and Node's internals are marked `in_app`, the code that is ours), the
  `release` (the commit, from `VERCEL_GIT_COMMIT_SHA`: present on Vercel, absent on the worker
  hosts), the `environment` (`APP_ENV`) and the tag `requestId` (the request id of an API call,
  the queue job's id for a job, the worker's id for a stray error);
- what it never holds: `server_name`, the raw stack text, the tenant id, field values of a tenant;
- what is not sent, and where to look instead: errors a handler answered (4xx), a worker's own
  queue or database errors (the worker's log lines and the heartbeat, "When the scheduled job
  stops"), jobs that expired (`jobs.failures`, staff app);
- how to check it: `SENTRY_DSN=<dsn> pnpm test:live sentry` sends one test event with frames
  (`docs/HUMAN_TODO.md` item 9.3).

**2. `docs/ARCHITECTURE.md`.** A new section at the very end:
`## 22. Error reports to Sentry (track TOBS)` (if `## 22.` exists by then, take the next free
number). It describes, in the style of section 21:

- the reporter, `packages/server/src/middleware/report.ts`: `envelopeOf` builds the envelope
  itself (no SDK: its packages fail `pnpm check:licences`), `exception.values[0]` with `type`,
  `value` and `stacktrace.frames` parsed from V8's stack lines (which lines count, the order,
  `in_app`, the 50-frame cap, query and hash removed from paths, unparsable lines skipped), the
  `release` from `VERCEL_GIT_COMMIT_SHA`, no `server_name`, no `extra.stack`;
- who calls it: `createApp` (default `reportError`), `createAdminApp` (the console line, then
  `reportError`), the client cron route (`CronRouteOptions.report`), the admin cron route, and the
  job runner through `configureJobs({ scrub, report })` set by `registerServerJobs` and
  `registerStaffJobs` (report on `lastAttempt` only, not awaited) and the workers' stray-error
  handlers (`stopOnSignal`, which waits up to 5 seconds before an uncaught exception ends the
  process);
- the rule for background reports: `reportableError(error, message)` of `@erp/jobs` keeps the
  name and the frame lines and replaces the message; why (`withholdJobMessage`, T02A attack 5);
- what is deliberately not reported (the worker's own pass errors, expired jobs) and why;
- the tests that hold it: `sentry-envelope.test.ts`, `one-reporter.test.ts`,
  `packages/jobs/test/report.test.ts`, `job-report.test.ts`, `packages/server-admin/test/report`,
  and the live check `pnpm test:live sentry`.

Take every name from the code as it now is (read the files), not from this brief; where the code
differs from this brief, the code wins and you say so in the report.

**3. `docs/HUMAN_TODO.md`, item 9.3** ("Error reports reach Sentry"). Add one sub-item after its
last `- Confirm:` line, in the same indentation (`   - `), wrapped like the lines around it:

> (from TOBS) Confirm: an issue shows the stack frames of our code (file and line, the frame that
> threw at the bottom) and the release (the commit). From a machine with the DSN,
> `SENTRY_DSN=<dsn> pnpm test:live sentry` sends one test event.

Nothing else in that file changes.

## Read

- `docs/RUNBOOK.md`, section `## Where the error reports are` (9 lines) and the heading of
  "When the scheduled job stops"
- `docs/ARCHITECTURE.md`, section `## 21.` (the style) and the line `1. request id, error
  mapping, Sentry` near line 491 (leave it)
- `docs/HUMAN_TODO.md` lines 420 to 432 (item 9.3)
- The code as built: `packages/server/src/middleware/report.ts` (and its parser file, if any),
  `packages/jobs/src/registry.ts` (`configureJobs`), `reportableError`, `packages/jobs/src/run.ts`
  (where it reports), `packages/jobs/src/worker.ts` (`stopOnSignal`),
  `packages/server/src/routes/cron.ts`, `packages/server-admin/src/app.ts` (default reporter, cron)
- `autobuild/reports/TOBS01.md` to `TOBS04.md` ("Deviations")

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Owns

- `docs/RUNBOOK.md` (the added paragraph), `docs/ARCHITECTURE.md` (the new section),
  `docs/HUMAN_TODO.md` (the one sub-item)
- `docs/DECISIONS.md`: a line `- TOBS05: …` at the very end, only if you decided something

## Do not change

- Everything under `packages/`, `apps/`, `tools/`, `e2e/`, `templates/`; `docs/contracts/**`,
  `docs/security/**`, `docs/acceptance/**`; `docs/BUILD_REPORT.md` (TOBS04 wrote the track's
  section); `.env.example`, `THIRD_PARTY.md`; `CLAUDE.md`, `docs/README.md`.

## Interfaces

- Consumes: the code of TOBS01 to TOBS03 and the reports.
- Provides: the documents the owner and later tracks read.

## Done when

- `pnpm verify` exits 0
- Check 1 of this step: no line of `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` or
  `docs/HUMAN_TODO.md` was removed or changed since the plan commit
- The runbook section holds `stack frames`, `oldest`, `in_app`, `VERCEL_GIT_COMMIT_SHA`,
  `server_name`, `withheld`, `staff worker`, `cron` and `pnpm test:live sentry` (check 2)
- `docs/ARCHITECTURE.md` has `## <n>. Error reports to Sentry (track TOBS)` holding
  `packages/server/src/middleware/report.ts`, `stacktrace`, `reportableError`, `configureJobs`,
  `VERCEL_GIT_COMMIT_SHA`, `lastAttempt`, `createAdminApp` and `cron` (check 3)
- Item 9.3 of `docs/HUMAN_TODO.md` holds the `(from TOBS)` line with `pnpm test:live sentry`
  (check 4); `node tools/checks/runbook.mjs` exits 0
- Run the checks with `node -e 'console.log(require("./autobuild/plan.json").steps[4].checks[<i>])' | sh`

## Out of scope

- `docs/BUILD_REPORT.md` (TOBS04); `docs/HOWTO.md` (no new recipe: a new process wires the
  reporter the way the test `one-reporter.test.ts` demands, and its failure message says how).
- Any change of code or test.
