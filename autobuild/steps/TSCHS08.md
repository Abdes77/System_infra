# TSCHS08 · Jobs: `schedule.holds.sweep` and `schedule.calendly.sync`

## Outcome

Holds stay true to the booking records without anyone watching, and a Calendly subscription that
disappeared is noticed and made again. Design `docs/design/part-37.md` 4; `autobuild/SPEC.md`
Q37.37. Reuse: the platform's queue and schedules (`@erp/jobs` `defineJob`, `defineSchedule`), not
the source's Inngest functions (`docs/DECISIONS.md`, "TSCH (plan): reuse existing job queue…").

`packages/server/src/schedule/jobs.ts` with `registerScheduleJobs()` (asks `jobByName` first, as
`inbox/jobs.ts`), listed in `registerServerJobs()` of `packages/server/src/jobs/index.ts`:

- `schedule.holds.sweep` (`packages/server/src/schedule/sweep.ts`): queue `automation`, feature
  `schedule.core`, `everySeconds` 600. A tenant without a usable binding is skipped. In one run,
  at most 500 holds, oldest first, with `{ again: { afterSeconds: 1 } }` when more remain:
  1. a hold `held` for more than 10 minutes whose booking record does not exist is deleted
     (the booking never got its record: the crash case of `bookSlot`);
  2. a hold `held` whose record exists and is not cancelled becomes `confirmed`;
  3. a non-cancelled hold that ends in the future whose record is gone or `cancelled` becomes
     `cancelled` (a member cancelled or deleted the record in the generic screens);
  4. a non-cancelled future hold whose record's `starts_at` or `ends_at` changed takes the
     record's times; when the exclusion constraint refuses that, the hold is left and counted.
  Records are read with `scheduleRecords(tenantId)` (TSCHS04) by the holds' booking ids
  (`getMany`), never listed; all hold changes of the run in one `ctx.commit` (audit
  `schedule.holds.sweep`, counts and booking ids only).
- `schedule.calendly.sync` (`packages/server/src/schedule/calendly-sync.ts`): queue `automation`,
  feature `schedule.calendly`, `everySeconds` 86,400. A tenant that is not connected does
  nothing. Otherwise `webhook_get` through `callConnector` (source `schedule`): an active
  subscription stores `calendly_synced_at`; a `404` or a non-active state subscribes again with
  the same callback URL and the sealed signing key (in `clean`), stores the new URI and clears
  `calendly_error_code`; a refusal (`401`, `403`, an unopenable box) stores its code in
  `calendly_error_code` and does not retry; a transient failure throws so the queue retries. The
  run takes `ctx.idempotencyKey` as the call's idempotency key.

Isolation: each job's entry in `packages/server/test/isolation-jobs/schedule.ts` (new, as
`inbox.ts` there: events naming A, B's ids and C's tenant; nothing of B or C read or changed;
`produced` for the sync: the calls recorded by the gate's fake name only A's subscription).

Tests (`packages/server/test/schedule/`): `sweep.test.ts` (each of the four rules; a held hold
younger than 10 minutes kept; the batch and `again`; an unbound tenant), `calendly-sync.test.ts`
(active, missing and re-subscribed, refused with its code, transient retried) with the gate's
fakes; both run the handlers through `runJobsUntilIdle` of `@erp/jobs/testing` as
`docs/HOWTO.md` "Add a job" says.

## Read

- `autobuild/SPEC.md` Q37.37; `docs/HOWTO.md` "Add a job", "Add a schedule"
- `packages/server/src/inbox/jobs.ts`, `inbox/sweep.ts` lines 1–80; `packages/server/src/jobs/index.ts`
- `packages/server/test/isolation-jobs/README.md`, `inbox.ts`; `packages/server/test/inbox/sweep.test.ts` lines 1–60
- `packages/server/src/schedule/{records,book,calendly}.ts` (TSCHS04, TSCHS05, TSCHS07)

## Owns

- `packages/server/src/schedule/{jobs,sweep,calendly-sync}.ts` (new), `packages/server/src/jobs/index.ts` (one line)
- `packages/server/test/schedule/sweep.test.ts`, `calendly-sync.test.ts`, `packages/server/test/isolation-jobs/schedule.ts` (new)

## Do not change

- Every frozen file; the tests of TSCHS04–TSCHS07; `packages/server/test/isolation/jobs.test.ts` beyond what its README asks; migrations; `e2e/**`.

## Interfaces

- Provides `registerScheduleJobs`, `SCHEDULE_HOLDS_SWEEP_JOB`, `SCHEDULE_CALENDLY_SYNC_JOB`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/sweep.test.ts packages/server/test/schedule/calendly-sync.test.ts packages/server/test/isolation/jobs.test.ts` passes
- `pnpm kpi:k1 --gate` passes with `tenant jobs covered n of n`, the two schedule jobs among them (run it in the background)

## Out of scope

- Reminders (out of the spec); calendars (TSCH2); procedures (TSCHS09).

## For the reviewer

Check that the sweep reads records only by the holds' ids through the schedule's system store and
cannot cancel a hold whose record is still live, that the 10-minute rule cannot delete a hold
whose `bookSlot` is still running, that the sync never sends the signing key anywhere but
Calendly's body and never re-subscribes after a refusal, and that both isolation entries assert
real effects. A duplicate of existing code (an own timer or retry loop) is a MUST finding.
