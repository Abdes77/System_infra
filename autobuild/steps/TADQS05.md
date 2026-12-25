# TADQS05 · [free] Reading

- Requirements: Q41.1542, Q41.2305, Q41.2308. Needs TADQS03b and TADQS04.

## Outcome

Once a week, and when an admin asks, the tenant's own sign-in is used to find its location and read its facts into the row. Every failure ends in a state that is right and honest; a run killed at any
moment or run twice leaves the old row or the new one, never half of either.

## Read

- `autobuild/steps/TADQ-common.md`, sections 1 to 3; `autobuild/SPEC.md`, Q41.1542, Q41.2305, Q41.2308
- `packages/server/src/schedule/jobs.ts`; `packages/server/src/schedule/calendars/sync.ts` (`write`, `writeRow`, `syncCalendars` with its clock); `packages/server/src/jobs/index.ts`
- `packages/jobs/src/run.ts` (`runHandler`, `againOf`), `packages/jobs/src/enqueue.ts`; `packages/server/src/connectors/call.ts` (the result, `transient`, `detail`); `readOAuthStatus` in `connectors/oauth/store.ts`
- `sync()` in `packages/server/test/schedule/calendars.test.ts`; `packages/server/test/isolation-jobs/{README.md,schedule.ts}`; `docs/HOWTO.md`, "Write a test that runs beside the whole suite"; `fake-google.ts` and the cases in `T`

## Owns

- `packages/server/src/advertising/business-profile/{store,states,read-job,jobs}.ts`
- `packages/server/src/jobs/index.ts`
- `packages/server/test/advertising/business-profile/{states,read-job}.test.ts`
- `packages/server/test/isolation-jobs/advertising-business-profile.ts`

## Do not change

- `packages/server/test/advertising/business-profile/cases/**`

## Interfaces and what is settled

- `states.ts`, pure: `dueAt(row, now)`, `signedInAgain(row, connectedAt)` (line C5) and what a result makes of a row, given `now: Date`. The table "States" and the text above it are the specification.
- `store.ts`: `readProfile(db)`, with `created_at` as text, and `updateProfile(...)`; nothing of this step inserts a row (a test looks into these files; TADQS08 does it in `request.ts` alone), so a run that goes on after `remove` or a tenant's closing
  brings nothing back.
- `read-job.ts`: the handler is `readBusinessProfile(ctx: JobContext, clock: () => Date = () => new Date())`; every decision about time, the slice included, reads this clock and nothing else. TADQS08 changes the default to `adsNow()` of TADS.
- The job `advertising.business-profile`, queue `bulk`, key `advertising.business_profile`, schedule every 86,400 seconds; `jobs.ts` registers it (`registerBusinessProfileJobs()`), one line in `registerServerJobs()`. Keys of the tenant from `tenant_runtime`,
  handed to `callConnector`, source `schedule`, with an idempotency key.
- `LAST_START_MS` is 2,000: with a renewal of 10 seconds, a request of 5 and 2 for writing a run ends within 19 of its 20 seconds. The spec's "at most 4 seconds" is its outer limit.
- Retries: `enqueueJob` with `runAt` and the payload `{ try: 1 | 2 | 3, of }`: the first in the same commit as `tried_at`, the second and third in a commit that leaves the row as it is. When the third fails too, and at C4, a `next_read_at` later than `tried_at` is set to `tried_at`: an early request is read by the next daily run; a payload of any other form counts as none.
- An account that does not pay: the job wants `account: 'waits'` (TADQ-common, "An account that does not pay"). When `defineJob` takes `account`, name it there; else only the line `Account:` of the report says so, and nothing in the handler asks for the stage.
- Accounts and locations are listed with the row's own connection only. The audit row and the event hold `state`, and a code where there is one. No text of a profile is in an audit row, event, payload, error or log line; an error of PostgreSQL that quotes
  the row (a check that refuses) is caught and thrown anew with its code alone.
- From TADQS03b: `get_location` does not compare the id in the answer with the one asked for. The job does: another id counts as `invalid_answer` (R7), its facts are never stored, and a test shows it. A page token of more than 1,000 characters is refused only when it is used (`invalid_input`): a listing that meets one ends as L5, never in a loop. After a renewal the fake answers with `person` unless the new token has an entry in `people`.
- The checks of migration 4195 (TADQS04): `ready` needs facts, `choose` candidates without a cursor, `closed` a location, `lost` none; facts stand only with a location, candidates only without one. So a state and what belongs to it change in one `update`, or the write is refused.

## Done when

- `states.test.ts` and `read-job.test.ts` run every case of step `TADQS05` with its id, the second against `fake-google.ts` through the real gate. No test waits: the clock moves per request, each continuation is a call of the handler
- rules without a case, each with a test of its own: the times of the second and third retry (5, 30 and 120 minutes, each from the end of the attempt before it, all with one `of`); the second read of R4 by a daily run whose `next_read_at` is days away; the `error_code` of R5; `not_verified` with `more` true (none verified and a page left at the 20th request); a new sign-in found in
  `choose` by a daily run
- the time budget: the constants add up to at most `RUN_LIMIT_MS`; a renewal in front of the second request; a run whose `signal` is aborted writes nothing, at each of its writes
- a row made with the column defaults (microseconds) is found by its `created_at`; 200 locations in 3 accounts, one of them twice, over several slices; a location outside the United States ends in `ready` with its address and areas; two runs at once and a run cut
  off between answer and write leave one right row; key off: no job runs; without the variables nothing changes
- the isolation entry: a run for A with B's and C's ids in the payload changes nothing of B or C and shows no word of their profiles
- `node autobuild/steps/tadq-checks.mjs tests TADQS05 packages/server/test/advertising/business-profile packages/server/test/isolation/jobs.test.ts packages/jobs` exits 0
- `node autobuild/steps/tadq-checks.mjs scope TADQS05` exits 0; the report has `Rule 14:`, `Provides:` and `Account: advertising.business-profile waits`
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- Deleting by age (TADQS06), procedures that make the row (TADQS08; tests insert it as the migrator does), the planner (TADQS09), 5,000 tenants (TADQS10).

## Review

Try the order nobody planned: `remove`, a new sign-in and `refresh` while the old run waits for Google; a retry that comes after a newer try; a 404, then a success, then a 404 a week later; a request asked for at the 59th minute.
