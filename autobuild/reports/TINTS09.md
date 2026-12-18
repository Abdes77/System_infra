STATUS: DONE

# TINTS09 · Delivery: integrations.deliver, the sweep, retries up to 24 hours, KINT1

## Done when

1. `pnpm verify` exits 0. Last run: `verify: pnpm test ok in 773.4 s`, `verify: ok in 773.5 s`, `EXIT 0`. Wall time **774 s**. Test Files 897 passed, 20 skipped; Tests 32590 passed, 33 skipped.

2. `pnpm test packages/server/test/integrations/deliver.test.ts` passes: 12 tests, Duration 10.0 s. The measured run takes 3.8 s and each rule case takes 0.1 to 0.3 s. Reading:
   `KINT1 short run: 18 record events, 54 rows planned, 36 sent, 18 skipped unchanged, 0 other, 0 worked late, 60 deliver runs, 36 vendor requests, 36 connector_calls (integrations), 0 duplicate vendor objects, 3.8 s`

   `INTEGRATIONS_KPI=1 pnpm test packages/server/test/integrations/deliver.test.ts` passes: 12 tests, Duration 100.3 s. Reading:
   `KINT1 full run: 500 record events, 1500 rows planned, 900 sent, 600 skipped unchanged, 0 other, 0 worked late, 1506 deliver runs, 900 vendor requests, 900 connector_calls (integrations), 0 duplicate vendor objects, 93.5 s`

   Both forms check every rule in the brief:
   - each event is planned once (one row per rule, unique keys, and a repeated `planRecordEvent` plans nothing);
   - each row is pushed once (one request per sent row by idempotency key, none for rows announced twice; the request log and `connector_calls` of source `integrations` agree);
   - a forced 429 (retry-after 120 gives `again: 120`) and a forced 503 (`again` 60, then 300) are retried and then sent;
   - a lasting 422 ends `failed` with `http_422`;
   - a 503 whose next try falls past 24 hours ends `failed` with `http_503`;
   - a row planned more than 24 hours ago ends `expired` with no call;
   - an unchanged record is `skipped` with `unchanged` and uses no quota;
   - at the quota limit the row ends `limit_calls` with no call;
   - a row of event `test` is recorded with call source `test`, and its vendor id is reused for the next push (a PATCH);
   - a run that throws on the last attempt ends `failed` with `internal`;
   - a run cut off after its claim leaves `locked_until = now + 120 s`;
   - the newer row behind it answers `again: 110` (the blocker's lock), and `again: 5` once that lock has run out;
   - the sweep job then plans both rows again and the stuck row is sent once (1 request);
   - a 429 through `runJobsUntilIdle` ends the run `again`, nothing runs the job before its time, and once the delayed job is released the row is `sent`;
   - no row is left pending, and there is one vendor object per record and rule.

3. `pnpm test packages/server/test/isolation/jobs.test.ts` passes: 38 tests. It includes
   `✓ tenant job integrations.deliver: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed` and
   `✓ tenant job integrations.sweep: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed`.

4. `pnpm kpi:k1 --gate` passes. I ran it in the background: `K1: 0 leaks (1508 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 131 of 131; tenant jobs covered 35 of 35)`, `EXIT 0`.

## What was built

- **`packages/server/src/integrations/deliver.ts`** has `deliverOnce(db, actor, rowId, { now, features, limits, lastAttempt })` → `{ again?: seconds }`, plus `RETRY_DELAYS_MS` and `retryDelayMs`. It runs the brief's steps 1 to 7 in order.
  - Every write goes through `commitChange` and names an event (ids only).
  - No transaction is open while the vendor is called.
  - The claim locks every pending row of the same rule and record in id order, so two claims of one pair wait for each other.
- **`packages/server/src/integrations/sweep.ts`** has `sweepIntegrations(ctx, now)`.
  - It picks pending rows that are due and whose lock is empty or ran out more than 60 s ago: at most 200, oldest first.
  - It plans them again in one `ctx.commit`, which always names `integrations.sweep.done { count }`, and answers `again` when more were waiting.
- **`packages/server/src/integrations/jobs.ts`** adds two jobs to `registerIntegrationJobs`:
  - `integrations.deliver`: queue `automation`, feature `integrations.core`, on `integrations.event.planned`. It writes only through `commitChange`, never `ctx.commit`, and returns `{ again: { afterSeconds } }`.
  - `integrations.sweep`: `defineSchedule`, every 300 s.
  - It also adds a test seam, `integrationJobHooks.now`.
- **Tests:** `packages/server/test/integrations/deliver.test.ts` is KINT1, and `packages/server/test/isolation-jobs/integrations.ts` gets the deliver and sweep entries.
- **Other files:** `.env.example` (`INTEGRATIONS_KPI=`), a `THIRD_PARTY.md` row for `deliver.ts`, and the four required lines plus one decisions line at the end of `docs/DECISIONS.md`.

Reuse and search (rules 14 and 15):
- Nothing here is generic, so I searched no registry.
- From the source's `server/deliver.ts` I ported only the listed rules:
  - the journal is checked first;
  - the claim;
  - one push at a time per record;
  - the outcome is written after the vendor answers;
  - `RETRY_DELAYS_MS` and `retryDelayMs`.
- I reused what main already has: `adapterConnection`/`callConnector` (the idempotency-key header and `connector_calls`), the job worker's `{ again }`, `defineSchedule`, delayed jobs, `lockUsage`/`monthUsage`/`addUsage` with `workflows.callsPerMonth`, `readForRule`, `applyMapping`/`payloadHash` and the inbox sweep pattern.
- I did not port `server/jobs.ts`, `crmCredentials`, `requeueForReconnect`, `syncOptions`, `fieldMappingFor` or `server/payload.ts`.

UI: none. This step builds no screen, so no `UI_DEFERRED` line is needed.

## Deviations

- **`packages/server/test/integrations/plan.test.ts` (TINTS08's test):** it asserted that planned rows are still `pending` after `runJobsUntilIdle`. With `integrations.deliver` registered, the same harness run now delivers those rows (no fakes there, so they ended `failed`), and verify failed. I added no new assertion and loosened none. Instead, the file now holds the deliverer's clock an hour back (`integrationJobHooks.now`): delivery answers `again`, the rows stay `pending`, and every assertion is unchanged. The seam is reset in `afterAll`.
- **`packages/server/src/integrations/records.ts` (TINTS08's):** `publishedSchema` is now exported. `applyMapping` needs the record type, so this is a one-word wiring change.
- **Order inside step 6:** the connection is read (`adapterConnection`) before the call is counted, so `connection_missing` uses no quota.
- **Missing connection:** at step 3 it ends `failed` with `connection_missing`. The brief names only `no_adapter`.
- **Claim no longer held at metering:** such a row is not pushed and counts nothing.
- **Expiry:** a row past 24 hours expires only when no live claim holds it. A claimed row expires at the next attempt after its lock runs out.
- **Unexpected error, not last attempt:** the claim is left to run out (the source freed it), so a run cut off after its push is not repeated at once.
- **Event topics:** commits that find the row no longer pending name `integrations.event.superseded`. A claim that finds the row held, or behind another row, names `integrations.event.waiting`. The expiry commit names `integrations.event.failed`.
- **Long vendor ids:** an `external_id` over the journal's 200 characters ends the row `failed` with `invalid_answer`.
- **Sweep:** it plans exactly the brief's rows. A fresh row, or a row due for retry, may therefore get a second event; the claim lets only one run push it.

All of these are recorded in `docs/DECISIONS.md`, except the `plan.test.ts` change, which is described here.

## Skipped

None. No live check: the vendors are the fakes of TINTS05 to TINTS07.
