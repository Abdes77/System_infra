# TINTS09 review: integrations.deliver, the sweep, KINT1

Independent review (Opus, high) of `git diff a7aada48..3ef6910d`. I formed these findings before reading the builder's report.

## Findings

### 1. MUST (fixed): the sweep's `again` loop planned the same 200 rows every second, with no end
`sweepIntegrations` picked the oldest 200 pending rows that were due and unlocked, and answered `again` (after 1 s) when more were waiting. It changed none of those rows. The continuation therefore picked the same 200 rows, still answered `again`, and kept doing so.

This happens whenever more than 200 rows are due and nothing writes to them. Rows waiting behind an older row of the same rule and record are such rows, because their wait writes nothing. Examples are a backlog after an outage, or many records updated twice while a vendor answers 503 for hours. In those cases the sweep ran every second for as long as the rows waited. Each run added 200 `integrations.event.planned` events, and each event became a delivery job that waited at the blocker's time. That breaks "never in a tight loop" and floods the queue.

**Fix** (`packages/server/src/integrations/sweep.ts`): this follows the inbox sweep, which also marks the rows it acts on.
- The sweep reads only rows that nothing has written for `SWEEP_QUIET_SECONDS`. That is the sweep period less the lock grace: 240 s.
- It sets `updated_at` to the run's time on the rows it plans again.
- It skips rows that a claim holds locked at that moment (`for update skip locked`). This also means the sweep never waits on a claim, so the two cannot deadlock.

The result: the continuation moves on to the next batch, the chain ends, and a row is planned again at most once per sweep period. A run cut off after its claim is now planned again 240 s after the claim instead of 180 s. That is still within one sweep period.

**Tests:**
- New: `the sweep moves on through a backlog of more than one batch and then stops` in `packages/server/test/integrations/deliver.test.ts`. It uses 205 rows. The first run plans 200 and answers `again`; the second plans the other 5 and stops; a third plans none of them. I confirmed it fails without the fix (`expected { again: … } to be undefined`).
- Changed: the cut-off test now runs its sweep at `max(CLAIM_SECONDS + LOCK_GRACE_SECONDS, SWEEP_QUIET_SECONDS) + 1` seconds after the claim. Its assertions are unchanged.
- Changed: the isolation fixture's stale row (`packages/server/test/isolation-jobs/integrations.ts`) now also has an old `updated_at`. It stands for a row claimed long ago, so its last write was long ago too.
- Recorded in `docs/DECISIONS.md` as a `TINTS09 (review)` line.

### 2. Low (not changed): the last-attempt `internal` ending is rarely reached
When an attempt throws, its claim is left to run out (120 s). The queue retries sooner than that (5–60 s). The retry sees the row still claimed and answers `again`, which starts a new continuation job with a fresh retry budget. So `lastAttempt` is seldom true when an attempt throws.

A row that throws every time therefore cycles until the 24-hour `expired` claim ends it. It is still bounded, and the sweep and the expiry together keep it from staying pending for ever. This is the same pattern as `inbox.send` (leave the claim to run out), and the brief asks for it. No change.

### 3. Note: rows waiting behind another row are planned again on each sweep
Each event adds one delayed delivery job that waits at the blocker's time. After fix 1 this is at most one job per row every 240 s. It is harmless: only one run can claim the row.

## Checked with no problem found
- **Exactly-once:**
  - The journal is read first, and only `pending` rows go on.
  - The claim locks the pending rows of the same rule and record in id order, so two claims of one pair wait for each other.
  - A row is refused while it is claimed, or while an older row of its pair is still pending.
  - The meter commit checks that the claim (`locked_until`) still belongs to this attempt before anything is pushed.
  - The outcome is written only after the vendor answers, and only to a row that is still pending.
  - The `integrations:<row id>` idempotency key goes on every call. `recovering` is set when the row already had a first attempt.
- **Known ids:** the last `sent` row of the rule and record (`test` rows included) supplies `known.externalId`. An equal hash gives `skipped` `unchanged` and uses no quota.
- **24-hour bound:** it is counted from `created_at`, at both places:
  - the claim, which gives `expired` for a row older than 24 hours unless a live claim holds it;
  - a retry whose next time would fall past 24 hours, which gives `failed` with its code.

  The sweep picks up rows that are due and unclaimed, so no row stays `pending` for ever.
- **Transactions and events:**
  - No transaction is open during a vendor call. `adapterConnection` reads in a closed transaction, and the push runs outside any `commitChange`.
  - Every commit names at least one event, with ids only: claimed, metered, sent, failed, skipped, retry, superseded, waiting.
  - The sweep commit always names `integrations.sweep.done { count }`.
  - The deliver job writes only through `commitChange(ctx.db, …)`, and its `again` continuation runs.
- **Secrets and values:**
  - Stored codes pass `SAFE_CODE`; anything else is stored as `internal`.
  - The only log line holds the row id and a flag.
  - No vendor text, record value or secret appears in a code, event, audit row or log.
- **Quota:** uses the workflows' `lockUsage`, `monthUsage`, `addUsage` and `callsPerMonth` (no duplicate). A skipped row counts nothing; a retry counts again. `limit_calls` names both the metered and failed events.
- **Isolation:** `rowId` must be a UUID. Every query is scoped by `tx.tenantId`. The K1 entries for deliver and sweep pass.
- **Reuse (rule 15):** no duplicate implementation. The job worker, `defineSchedule`, `callConnector`'s key, `readForRule` and the workflow usage are all reused. The THIRD_PARTY row for `deliver.ts` and the four DECISIONS lines are present.
- **Frozen contract files:** none changed by the step (`packages/*/test/contract/**`, `docs/contracts/**`).
- **Scope:** no UI, no `e2e/**`.

## Commands run (after the fix)
- `pnpm verify`: exit 0 (`verify: ok in 723.6 s`, 32591 tests passed).
- `pnpm test packages/server/test/integrations/deliver.test.ts`: 13 passed.
- `INTEGRATIONS_KPI=1 pnpm test packages/server/test/integrations/deliver.test.ts`: 13 passed (500 events, 0 duplicate vendor objects asserted).
- `pnpm test packages/server/test/isolation/jobs.test.ts`: 38 passed, including `tenant job integrations.deliver: …` and `tenant job integrations.sweep: …`.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (1508 cases, 0 failed; … tenant jobs covered 35 of 35)`.

I also added a row to `autobuild/FABLE_OWED.md`, as the brief asks.
