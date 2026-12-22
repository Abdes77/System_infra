# TSCHS08 review

Reviewed diff de022326..6e4b1c26 against autobuild/steps/TSCHS08.md, plus holds.ts, records.ts, book.ts, calendly.ts and the Calendly connector type.

## Problems found

1. **Minor, test honesty** (`packages/server/test/schedule/sweep.test.ts`, "a move refused for overlap is skipped…"). The test said "The skipped hold is read again later, not at once", but it only counted the audit rows of the run that had just finished. That assertion was always true and proved nothing. **Changed:** the test now runs the sweep a second time. It checks that this run writes no audit row, because the skipped hold, the checked hold and the deleted stray are not read again. It also re-reads the hold to check that it still has its old times.

## Checked, no change needed

- **Sweep reads records only by id.** `sweepHolds` reads records only by the holds' booking ids. It uses `getMany` in chunks of `GET_MANY_IDS_MAX`, through `scheduleRecords` (the system store, limited to the bound type), and never lists records. An unbound or stale tenant (`ScheduleBindingError`) is skipped.
- **Each rule is guarded.**
  - Rule 1: the delete re-checks `state = 'held'` and the age inside the commit, so a young `held` hold is never deleted.
  - Rule 2: the confirm only affects holds that are still `held`.
  - Rule 3: only `confirmed` holds that end in the future are cancelled, and a live (not cancelled) record never causes a cancel.
  - A `held` hold whose record is cancelled is left alone, as the brief says.
- **Age rule for a missing record (rule 3).** A `confirmed` hold whose record is missing is cancelled only after 10 minutes. This is recorded in DECISIONS and is justified: a Calendly delivery writes its hold before its record.
- **Moves.** A move goes through `writeHold` with `refuseOverlap` and `dayLimit`. A refusal is answered, not thrown, so it never aborts the run.
  - The run takes the settings lock first, the same lock `writeHold` takes, so lock order is consistent.
  - The run re-reads the hold `for update` at its old times before moving it, so a cancel or move made in the meantime is not undone.
  - All changes go in one `ctx.commit`. The audit holds counts and ids only.
- **Batch and `again`.** The run reads at most 500 holds, oldest first, and answers `again` when more remain. A checked or skipped hold gets a new `updated_at`, which stops the same 500 from being read in every run (recorded in DECISIONS).
- **Sync.**
  - With no link row it does nothing.
  - `webhook_get` goes through `callConnector` with source `schedule` and the run's idempotency key.
  - An active subscription stores `synced_at`.
  - A `404` or a state other than active leads to `current_user` (recorded deviation, needed for the subscribe input), then `webhook_delete` (a `404` is fine), then `webhook_subscribe` with the same URL and the sealed key. The key is in the body only and listed in `clean`.
  - Refusals (401/403/409/other, an unopenable box) are stored in `error_code` and nothing more is done in that run.
  - A transient failure throws `ScheduleCalendlyCallError`, so the queue retries.
  - Only `tenant.schedule_calendly` is written, never the settings version.
  - If the link was removed while the run was calling, the new subscription is deleted again.
- **No duplicate code.** There is no timer or retry loop of the step's own: `defineJob` and `defineSchedule` run both jobs, and the queue does the retries.
- **Isolation entries.** Both entries in `packages/server/test/isolation-jobs/schedule.ts` check real effects:
  - Sweep: A's stray hold is deleted and A's hold with a record is confirmed.
  - Sync: the exact call order, A's one new subscription, and `synced_at`.
- **Scope.** The one edit outside Owns, exporting `subscriptionIdOf` from `calendly.ts`, is minimal wiring and is recorded.
- **Frozen files and copied code.** No frozen contract file and no migration changed. Nothing was copied, so no `THIRD_PARTY.md` row is needed.

## Observations, not changed (follow the brief as written)

- A `held` hold whose record was cancelled before the sweep confirmed it is never released. The brief says a `held` hold is touched by no rule except rule 2. Such a hold keeps its slot busy and is read in every run. If 500 or more ever existed, every run would answer `again` with nothing to do.
- If the sync's `webhook_subscribe` reached Calendly but the answer was lost, the retry can get `409` (that callback URL already exists). The `409` is then stored as a refusal while the subscription actually works. Recovering from this would mean listing Calendly's subscriptions, which is out of this step's scope.

## Commands run

- `pnpm test packages/server/test/schedule/sweep.test.ts packages/server/test/schedule/calendly-sync.test.ts packages/server/test/isolation/jobs.test.ts`: 3 files, 62 tests passed. After the fix, `sweep.test.ts` was run again: 13 passed.
- `pnpm verify`: "verify: ok in 618.8 s", exit 0.
- `pnpm kpi:k1 --gate`: "K1: 0 leaks (1532 cases, 0 failed; … tenant jobs covered 34 of 34)", exit 0.
