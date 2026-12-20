# Spec of track TOBS: error reports reach Sentry with stack frames

A small go-live track of priority 1, part 0 (9 December 2026, owner's conversation). The owner set
up a Sentry project today; a test error from `createApp`'s `onError` reached it. It needs no other
track. Step ids `TOBS01`…; requirement ids `QOBS.<n>`. No migration. No new UI.

## Requirements

- **QOBS.1 Stack frames.** `packages/server/src/middleware/report.ts` today sends the stack only
  as `extra.stack` text, so Sentry shows no frames. Send `exception.values[0]` with `type`,
  `value` and `stacktrace.frames` parsed from `err.stack`: oldest frame first, each with
  `filename`, `function`, `lineno`, `colno`, and `in_app` true for frames outside
  `node_modules`. Scrub as the reporter already scrubs (no secrets, no tenant data, no query
  values in messages or paths); an unparsable line is skipped, never sent raw.
- **QOBS.2 Release.** `release` is the git SHA from `VERCEL_GIT_COMMIT_SHA` when set, absent
  otherwise. `server_name` is omitted.
- **QOBS.3 One reporter everywhere.** Confirm (with a test or a check) that the client API, the
  admin API and the job workers all report through this same reporter; if one does not, wire it
  to the same reporter.
- **QOBS.4 Tests.** Unit tests of the envelope shape: frames parsed and ordered, `in_app`,
  scrubbing, `release` with and without the variable, no `server_name`, an error without a stack.
- **QOBS.5 Rules.** No Sentry SDK (the licence rule and the dependency stay as they are; the
  reporter keeps sending the envelope itself). No DSN or other secret in the repository; the DSN
  stays an environment variable. Nothing else in the reporter changes.

## Step outline

1. `TOBS01` (sonnet, medium): QOBS.1, QOBS.2, QOBS.4.
2. `TOBS02` (sonnet, medium): QOBS.3, acceptance (`pnpm verify`), the documents (RUNBOOK line on
   what Sentry receives).
