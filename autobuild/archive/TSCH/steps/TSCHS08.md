# TSCHS08 · Jobs: `schedule.holds.sweep` and `schedule.calendly.sync`

## Outcome

Holds stay true to the booking records without anyone watching, and a Calendly subscription that
disappeared is noticed and made again. Design `docs/design/part-37.md` 4; `autobuild/SPEC.md`
Q37.37. Reuse: the platform's queue and schedules (`@erp/jobs` `defineJob`, `defineSchedule`), not
the source's job functions (`docs/DECISIONS.md`, "TSCH (plan): reuse existing job queue…").

`packages/server/src/schedule/jobs.ts` holds `registerScheduleJobs()`. It asks `jobByName` first,
as `inbox/jobs.ts` does, and is listed in `registerServerJobs()` of
`packages/server/src/jobs/index.ts`.

**`schedule.holds.sweep`** (`packages/server/src/schedule/sweep.ts`): queue `automation`, feature
`schedule.core`, `everySeconds` 600.
- A tenant without a usable binding is skipped.
- One run reads at most 500 holds, oldest first, and answers `{ again: { afterSeconds: 1 } }` when
  more remain.
- Records are read with `scheduleRecords(tenantId)` (TSCHS04a), only by the holds' booking ids
  (`getMany`), never listed.
- The rules:
  1. A hold `held` for more than 10 minutes whose booking record does not exist is deleted (the
     crash case of `bookSlot`). A `held` hold is touched by no other rule, except rule 2.
  2. A hold `held` whose record exists and is not cancelled becomes `confirmed`.
  3. A `confirmed` hold that ends in the future, whose record is gone or `cancelled`, becomes
     `cancelled` (a member cancelled or deleted the record in the generic screens).
  4. A `confirmed` future hold whose record's `starts_at` or `ends_at` changed takes the record's
     times through `writeHold` (TSCHS05: the lock, then the overlap query and the day count, the
     hold itself excluded). When `writeHold` answers either refusal (`schedule_slot_taken` or
     `schedule_day_full`), the move is skipped and counted; it never relies on a database
     error, which would abort the run's transaction.
- All hold changes of the run go in one `ctx.commit` (audit `schedule.holds.sweep`, counts and
  booking ids only).

**`schedule.calendly.sync`** (`packages/server/src/schedule/calendly-sync.ts`): queue
`automation`, feature `schedule.calendly`, `everySeconds` 86,400.
- A tenant without a `tenant.schedule_calendly` row does nothing.
- Otherwise it calls `webhook_get` through `callConnector` (source `schedule`, idempotency key
  `ctx.idempotencyKey`), and handles the answer. It uses `openCalendlySigningKey` and
  `calendlyCallbackUrl` of TSCHS07a:
  - an active subscription stores `synced_at`;
  - a `404` or a non-active state subscribes again: first `webhook_delete` of the old URI (a
    `404` is fine), then `webhook_subscribe` with the same callback URL and the sealed signing key
    (in `clean`); the new URI is stored and `error_code` cleared;
  - a refusal (`401`, `403`, `409`, an unopenable box) stores its code in `error_code` and is
    not retried;
  - a transient failure throws, so the queue retries.
- It writes only `tenant.schedule_calendly`, never the settings `version`.

**Isolation.** Each job's entry in `packages/server/test/isolation-jobs/schedule.ts` (new, as
`inbox.ts` there): events naming A, B's ids and C's tenant, with nothing of B or C read or
changed. For the sync, `produced` holds the calls recorded by the gate's fake, which name only A's
subscription.

**Tests** (`packages/server/test/schedule/`). Both files run the handlers through
`runJobsUntilIdle` of `@erp/jobs/testing`, as `docs/HOWTO.md` "Add a job" says.
- `sweep.test.ts`:
  - each of the four rules;
  - a `held` hold younger than 10 minutes without a record is left untouched by every rule;
  - a hold whose move is refused for overlap is skipped while the run's other changes are
    committed;
  - the batch and `again`;
  - an unbound tenant.
- `calendly-sync.test.ts`, with the gate's fakes and `calendly-support.ts` (TSCHS07a):
  - active;
  - missing, then deleted and subscribed again;
  - `409` and `401` stored as refusals;
  - a transient failure retried.

## Read

- `autobuild/SPEC.md` Q37.37; `docs/HOWTO.md` "Add a job", "Add a schedule"
- `packages/server/src/inbox/jobs.ts`, `inbox/sweep.ts` lines 1–80; `packages/server/src/jobs/index.ts`
- `packages/server/test/isolation-jobs/README.md`, `inbox.ts`
- `grep -n '^export' packages/server/src/schedule/*.ts`, then `holds.ts` and `calendly.ts` (TSCHS05, TSCHS07a)

## Owns

- `packages/server/src/schedule/{jobs,sweep,calendly-sync}.ts` (new), `packages/server/src/jobs/index.ts` (one line)
- `packages/server/test/schedule/sweep.test.ts`, `calendly-sync.test.ts`, `packages/server/test/isolation-jobs/schedule.ts` (new)
- Measurement output as `pnpm kpi:k1` writes it (`autobuild/kpi.json`, `docs/KPI_LOG.md`)

## Do not change

- Every frozen file; the tests of TSCHS04a–TSCHS07b; `packages/server/test/isolation/jobs.test.ts` beyond what its README asks; migrations; `e2e/**`.

## Interfaces

- Provides `registerScheduleJobs`, `SCHEDULE_HOLDS_SWEEP_JOB`, `SCHEDULE_CALENDLY_SYNC_JOB`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/sweep.test.ts packages/server/test/schedule/calendly-sync.test.ts packages/server/test/isolation/jobs.test.ts` passes
- `pnpm kpi:k1 --gate` passes with `tenant jobs covered n of n`, the two schedule jobs among them (run it in the background)

## Out of scope

- Reminders (out of the spec); calendars (TSCH2); procedures (TSCHS09).

## For the reviewer

Check that:

- the sweep reads records only by the holds' ids, through the schedule's system store;
- it cannot cancel a live booking's hold or delete a young `held` hold;
- a move goes through `writeHold` and never aborts the run;
- the sync deletes before it subscribes, never sends the key anywhere but Calendly's body, and
  never re-subscribes after a refusal;
- both isolation entries assert real effects.

A duplicate of existing code (an own timer or retry loop) is a MUST finding.
