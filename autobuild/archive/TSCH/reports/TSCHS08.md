STATUS: DONE

## Done when

- `pnpm verify` exits 0: ran `pnpm verify` (log: "verify: ok in 633.8 s", exit 0).
- `pnpm test packages/server/test/schedule/sweep.test.ts packages/server/test/schedule/calendly-sync.test.ts packages/server/test/isolation/jobs.test.ts`: 3 files, 62 tests passed (13 sweep, 12 sync, 37 isolation jobs, with the two new `tenant job schedule.…` cases).
- `pnpm kpi:k1 --gate`: "K1: 0 leaks (1532 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 131 of 131; tenant jobs covered 34 of 34)". The two schedule jobs are among the 34. `autobuild/kpi.json` was rewritten by the measurement.

## Built

- `packages/server/src/schedule/sweep.ts`, `calendly-sync.ts`, `jobs.ts` (`registerScheduleJobs`, `SCHEDULE_HOLDS_SWEEP_JOB`, `SCHEDULE_CALENDLY_SYNC_JOB`), one line in `packages/server/src/jobs/index.ts`.
- `subscriptionIdOf` in `calendly.ts` is now exported (one word), for the check of the new subscription URI.
- Tests: `test/schedule/sweep.test.ts`, `calendly-sync.test.ts`; isolation entries `test/isolation-jobs/schedule.ts`. Both entries assert real effects: the sweep case deletes A's stray hold and confirms A's other hold, and B and C hold a deletable stray hold each. The sync case has A's subscription vanish at the fake, and checks the call order and A's new subscription. `produced` returns the fake's recorded calls, then closes the fake.
- The sweep tests cover the four rules, a young held hold left untouched, a move refused for overlap (skipped, the run's other changes committed), the 500 batch with `again`, an unbound tenant and a second tenant. The sync tests cover no link, active, missing then deleted and subscribed again, a stale `error_code`, 409/401/403 stored, a refused subscribe, an unopenable box, two transient failures retried, no secret in the traces, and another tenant.

## Deviations

- Rotation mark (DECISIONS): a confirmed hold the run looked at and left as it is, and a skipped move, get `updated_at` now, and the read takes confirmed holds only when `updated_at` is older than 5 minutes. The brief's plain "oldest 500" would read the same 500 holds forever and `again` would never end for a tenant with more live holds.
- Rule 3 with a missing record cancels only a hold older than 10 minutes. A hold whose record is `cancelled` is cancelled at once. Reason: TSCHS07b writes the Calendly hold `confirmed` before the record.
- The sweep takes the `schedule_settings` lock first and re-checks each hold's state in its statements. A move re-reads the hold `for update` by its old times before `writeHold`, so a concurrent cancel is not undone.
- The sync calls `current_user` before the delete, because `webhook_subscribe` needs the user and organization URIs. The key is opened before anything is deleted. If the link was removed while the run was calling, the new subscription is deleted again.
- Non-active state (a subscription that exists but is not `active`) is handled in code the same as a `404`; the fake of TSCHS07a cannot answer another state and I did not change it, so only the `404` path is tested.
- The isolation sweep entry does not publish the booking type: the world's tenants already hold the CRM template's booking type, so `prepare` only binds.

## Skipped

None. No live check is needed; Calendly is the fake behind the real gate.

## Use existing code

No search: platform glue only. Reused `defineJob`/`defineSchedule`, `callConnector`, `scheduleRecords`, `writeHold`, `commitChange` through `ctx.commit`. No file copied; no `THIRD_PARTY.md` row.

## UI_DEFERRED

No screen built.
