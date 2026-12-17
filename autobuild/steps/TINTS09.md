# TINTS09 · Delivery: the job `integrations.deliver`, the sweep, retries up to 24 hours, KINT1

## Outcome

Each planned journal row becomes one push with the record's newest values and ends `sent`,
`skipped` or `failed`; passing failures retry for up to 24 hours; no row stays `pending` for ever;
no vendor object is made twice for one record and rule (`autobuild/SPEC.md` Q37.75, KPI KINT1).

`packages/server/src/integrations/deliver.ts`, `deliverOnce(db, actor, rowId, { now, features,
limits, lastAttempt })` → `{ again?: number }` (exported for tests; the clock injectable), in this
order; every write goes through `commitChange`, **every commit names at least one event** (ids
only; `commitChange` refuses a change without one, `packages/db/src/write-path.ts`), and nothing
holds a transaction while a vendor is called:

1. Read the row: only `pending` goes on; one not yet due answers `again` at its `next_attempt_at`.
2. Claim it (`commitChange`, event `integrations.event.claimed { id }`): a row whose `created_at`
   is more than 24 hours ago ends `failed`, code `expired` (so a row whose runs are always cut off
   still ends). Else set `locked_until = now + 120 s` (and `first_attempt_at` if null; a row that
   had one already is `recovering`) only when it is not locked and no other row of the same
   `(rule_id, record_id)` is locked or an older `pending` row: one row of a record and rule at a
   time, oldest first. A row that cannot claim answers `again` at the blocker's `locked_until` or
   `next_attempt_at` (the later, at least 5 s), never in a tight loop.
3. The rule (`readRule`, TINTS08): gone or inactive → `skipped`, code `rule_inactive`. The
   adapter: `adapterForConnector(connection's connector)` (`readConnection` of
   `packages/server/src/connectors/store.ts`); none → `failed`, `no_adapter`.
4. The record again, newest values, through `readForRule` (the rule's role store and its
   conditions, TINTS08): null → `skipped`, `record_unavailable`; `role_gone` → `failed`.
5. `applyMapping` (TINTS03) → fields; `payloadHash`. The last `sent` row of the same `(rule_id,
   record_id)` gives `known.externalId` (rows of event `test`, TINTS11, count too: same
   connection and object, which TINTS10 never lets a rule change); when its `payload_hash` equals
   this one → `skipped`, `unchanged`. Then, in its own `commitChange` (event
   `integrations.event.metered { id }`), the call quota: `lockUsage`, `monthUsage`,
   `addUsage(tx, { calls: 1 })` of `packages/server/src/workflows/usage.ts`, limit
   `workflowLimitsOf(limits).callsPerMonth` (`workflows/limits.ts`; limits from
   `platformApi().tenant_runtime`); over it the row ends `failed`, code `limit_calls`, retryable
   by `integrations.events.retry`. Each attempt that goes on to the vendor counts one call, a
   retry too (it calls out again); a skipped row counts nothing.
6. `adapter.push(conn, rule.object, fields, 'integrations:' + row id, known, { recovering })`
   with `conn` from `adapterConnection(db, actor, { connectionId: rule.connectionId, features,
   source, idempotencyKey })` (TINTS02), where `source` is `'test'` for a row of event `test`
   (TINTS11) and `'integrations'` otherwise. Each adapter object declares `maxCalls` and its
   operations ask the gate for `policy.timeoutMs` so that `maxCalls × timeout ≤ 15 s` (TINTS05 to
   TINTS07), inside the 20 s run limit (`RUN_LIMIT_MS`, `packages/jobs/src/run.ts`); a run cut
   off anyway leaves its claim to run out and the sweep picks the row up.
7. Outcome, one `commitChange`: success → `sent`, `external_id`, `created`, `payload_hash`,
   `sent_at`, lock cleared, event `integrations.event.sent { id }`; a lasting `IntegrationError`
   → `failed` with its code, event `integrations.event.failed { id }`; skipped → event
   `integrations.event.skipped { id }`; a passing one → `attempts + 1`, `next_attempt_at = now +
   delay` where delay is 1, 5, 15, 60, 240 minutes then 240 again (the source's
   `RETRY_DELAYS_MS`), at least the vendor's `retryAfterSeconds`, event
   `integrations.event.retry { id }`; when that time is more than 24 hours after the row's
   `created_at` the row is `failed` with the code instead. On the queue's last attempt
   (`ctx.lastAttempt`) a thrown error ends the row `failed`, code `internal`, before it rethrows.
   Error codes never hold a vendor text, a value or a secret.

The job `integrations.deliver` (queue `automation`, feature `integrations.core`) is added to
`registerIntegrationJobs()` and takes `onEvent('integrations.event.planned', job)`; its handler
calls `deliverOnce` and returns `{ again: { afterSeconds } }` when asked, so waits use the
queue's own delayed jobs; `deliverOnce` writes only through `commitChange(db, …)`, never
`ctx.commit` (that marks the event done and the `again` continuation would be skipped,
`packages/jobs/src/run.ts`). **The sweep** `integrations.sweep` (`defineJob` plus `defineSchedule`,
every 300 s, queue `automation`, feature `integrations.core`; the pattern of
`packages/server/src/inbox/sweep.ts` and `inbox/jobs.ts`): `pending` rows that are due and whose
lock is empty or expired (`locked_until < now - 60 s`), at most 200 per run, oldest first, get a
new `integrations.event.planned { id }` in the run's one `ctx.commit` (and `again` when there
were more); with nothing to do the commit names `integrations.sweep.done { count }`. Isolation
entries for both jobs in `packages/server/test/isolation-jobs/integrations.ts`.

**KINT1** `packages/server/test/integrations/deliver.test.ts` (the shape of
`packages/server/test/inbox/kpi.test.ts`: without `INTEGRATIONS_KPI` a small run, at most 15 s,
that proves the rules and prints readings; with `INTEGRATIONS_KPI=1` the full run): two
tenants, rules on the three fake vendors of TINTS05 to TINTS07 (`fake-vendors.ts`), 500 record
events (creates and updates of the same records, some delivered twice, `runJobsUntilIdle` of
`@erp/jobs/testing`, and `deliverOnce` with a later `now` for the delayed retries): each event
planned once, each row pushed once (`connector_calls` with source `integrations` and the fakes'
request logs agree), forced 429 and 503 failures retried and then sent, a lasting 422 `failed`
with `http_422`, a failure past 24 hours `failed`, an unchanged record `skipped`, a run that
throws on the last attempt `failed` `internal`, a run cut off after the claim (lock left) picked
up again by the sweep and sent once, a row blocked behind a stuck row answering `again` at the
blocker's time, a row older than 24 hours never sent ends `expired`, the call quota (`limit_calls`
at the limit; an unchanged update uses no quota), a row of event `test` recorded with call source
`test`, a 429 through `runJobsUntilIdle` leaving a delayed continuation job that sends the row
after the delay, and **0 duplicate vendor objects** (one object per record and rule). Add `INTEGRATIONS_KPI=` to `.env.example`.

## Rules for this step

- **Reuse before port** (builder rule 15): use `adapterConnection`/`callConnector` (its
  `idempotency-key` header), the job worker's `{ again }`, `defineSchedule` and delayed jobs, the
  workflow usage functions, `commitChange`; port from the source's `server/deliver.ts` only the
  rules listed (journal checked first, claim, one push at a time per record, outcome after the
  answer, `RETRY_DELAYS_MS`, `retryDelayMs`), adapted; `THIRD_PARTY.md` row for `deliver.ts`.
  Not ported: `server/jobs.ts`, `crmCredentials`, `requeueForReconnect`, `syncOptions`,
  `fieldMappingFor`, `server/payload.ts`. Write at the end of `docs/DECISIONS.md` (one line each):
  `- TINTS09: reuse existing job worker (onEvent, { again }, defineSchedule) and the inbox sweep pattern instead of port of the source's server/jobs.ts and its sweeper`,
  `- TINTS09: reuse existing callConnector idempotency-key header and connector_calls record instead of port of the source's integration_records lock and request log`,
  `- TINTS09: reuse existing readForRule (the role's record store) instead of port of the source's server/payload.ts`,
  `- TINTS09: reuse existing workflow call quota (lockUsage, monthUsage, addUsage, workflows.callsPerMonth) instead of a new limit for pushes`.
  A duplicate of existing code is a MUST finding for the reviewer.
- Builder rule 14 (nothing generic); no own AI harness; no UI (rule 16); `e2e/**` untouched.
  Quote your `pnpm verify` wall time in the report.

## Read

- `packages/server/src/integrations/*.ts`; `packages/server/src/inbox/send/job.ts` lines 1–60, `inbox/sweep.ts` lines 1–40, `inbox/jobs.ts`
- `packages/server/src/workflows/steps/callConnector.ts` lines 85–130, `workflows/usage.ts`, `workflows/limits.ts`
- `docs/HOWTO.md` "Add a job", "Add a schedule"; `packages/server/test/inbox/kpi.test.ts` lines 1–60
- the source's `packages/integrations/src/server/deliver.ts` lines 1–140 and `deliverOnce` (from line 597)

## Owns

- `packages/server/src/integrations/{deliver,sweep,jobs}.ts`; `packages/server/test/integrations/deliver.test.ts`; `packages/server/test/isolation-jobs/integrations.ts` (deliver and sweep entries); `.env.example` (one line)
- `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/server/src/connectors/{call,registry,store}.ts`, `packages/jobs/**`,
  `packages/server/src/workflows/**`; `packages/server/src/integrations/{adapter,common,registry,mapping}.ts`,
  the adapters and their tests; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/integrations/deliver.test.ts` passes (small run, under 15 s);
  `INTEGRATIONS_KPI=1 pnpm test packages/server/test/integrations/deliver.test.ts` passes with 500 events and 0 duplicate vendor objects (quote the readings)
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes, with `tenant job integrations.deliver: …` and `tenant job integrations.sweep: …`
- `pnpm kpi:k1 --gate` passes (run it in the background)

## Out of scope

- Procedures (TINTS10, TINTS11; they use `deliverOnce` and the journal's states); attack cases (TINTS12).

## For the reviewer (independent: you did not see the work)

Check exactly-once (claim, order per record and rule, outcome after the answer), the 24-hour bound
from `created_at`, no row pending for ever, known ids reused, no transaction open during a call,
every commit with an event, no secret or value in a code, event or log; duplicates are a MUST. Always write `autobuild/reports/TINTS09.review.md`, even with no findings. Do not read
`autobuild/reports/TINTS09.md` before you have formed your own findings. Then append one row to
the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINT | TINTS09 | independent review of integrations.deliver and integrations.sweep (exactly-once, bounds, secrets) done on Opus at high; Fable second look owed | git log --oneline --grep '^TINTS09' |`.
