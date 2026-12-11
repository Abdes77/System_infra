# TINBS12 review (independent, Opus at high)

Reviewed: `git diff fb917382..46692be9` (sweep.ts, routes.ts, jobs.ts, the ingest's notify call,
the kind and its texts, the three tests, the isolation-jobs entries, THIRD_PARTY rows, DECISIONS
lines), with the surrounding send job, outbound, stage, channel store, notify, recipientAccess and
the `platform_api.inbox_route_*` functions. I formed these findings before reading the builder's
report.

## Problems found

1. **Sweeper: a hot loop and a blocked slice from queued rows it can never act on (medium; fixed).**
   The `queued` slice read the 201 oldest `queued` outbound rows of any record type, and only then
   dropped those not of the bound message type, or all of them when the tenant had no usable
   binding (`InboxBindingError`). Those rows are never touched, so they stay oldest. With 200 or
   more of them (a tenant re-bound to another message type, or a stale binding with a backlog):
   - every run answered `again` after 1 second for ever (one sweep a second per tenant);
   - valid queued rows behind them were never re-queued or deleted.

   Fix in `packages/server/src/inbox/sweep.ts`:
   - The new `queuedSlice` first checks whether any old queued row exists, and only then reads the
     binding.
   - It then reads only rows of the bound message type (`candidates(…, typeId)`).
   - A tenant without a usable binding has no queued slice, and `more` is false.

   Test added in `packages/server/test/inbox/sweep.test.ts` ("queued rows of a type that is not
   the bound message type neither hold the slice nor make it run again"):
   - 201 one-hour-old queued rows of an unbound type, plus one lost reply of 301 s.
   - The sweep answers `undefined`, the lost reply gets its `job.inbox.send`, and the foreign rows
     are unchanged.
   - Before the fix the test failed with `expected { again: { afterSeconds: 1 } } to be undefined`.

2. **Reconcile: race window on release (low; not changed).**
   - `inbox_route_release(tenant, kind, account)` deletes the tenant's route whatever channel it
     names now. The run checks the channel from its earlier read of the routes, but does not
     check again just before releasing.
   - The route can only change in between if a second run releases it and an administrator
     claims the account for a new channel within those milliseconds. Under one daily schedule per
     tenant, that does not happen in practice.
   - Even then, only the tenant's own route is affected, never another tenant's.
   - A fix needs a channel-checked release function (a platform migration), which is outside this
     step.

3. **Reconcile and the email poll undo each other (low; outside this step).** The builder's report
   already notes this:
   - The TINBS08 poll sets an `error` email channel back to `active` after a good poll, so a
     channel that reconcile marked `inbox_route_taken` turns active again.
   - Reconcile's next daily run then marks it again and notifies the administrators again (once a
     day, not once).
   - Recommended for TINBS13: the poll should leave `inbox_route_taken` alone.

## Checked and correct

- **Reconcile isolation.**
  - It reads routes only through `inbox_routes_of(ctx.tenantId)`, and channel rows only through
    `ctx.db`.
  - Release and claim always pass `ctx.tenantId`. The platform functions touch only that tenant's
    rows, and `ROUTE_TAKEN` never moves another tenant's route.
  - Channel writes are re-checked inside `ctx.commit` and keep an administrator's pause or disable.
  - The audit row and the event hold channel ids and counts only, never an account id.
  - Proven by the tests "never releases or claims another tenant's routes" and "a claim another
    tenant holds…".
- **Sweeper: ids first, drafts never touched.**
  - A staged row gets only a new event, and the ingest finishes it from its stored ids and command
    ids (half-done test: same counts).
  - `draft` is never in any read; a 400-day draft, with or without its record, is unchanged.
  - A `sending` row is set back to `queued` only after 15 minutes (the send job's per-part
    heartbeat keeps a live run's `updated_at` fresh).
  - The resend test shows the transport received exactly the keys `inbox.send:<id>:0..2`, each
    delivered once.
  - There is one `ctx.commit`, and every write re-checks state and age.
- **Notification.**
  - It goes to the conversation's assignee, else the lead's.
  - It is sent only when `recipientAccess` finds a current member whose own store answers the
    conversation.
  - `dedupeKey` is per conversation and UTC hour, backed by the unique
    `(tenant_id, user_id, dedupe_key)`.
  - The `notify` call comes after the existing writes of step 5 inside the same `ctx.commit`, and
    the read happens before it with no transaction open, so TINBS07's write order is unchanged.
  - A repeat ingest stops at `NotStaged` before `notify`.
- **Kind and texts.**
  - The kind has feature `inbox.core` and defaults inbox on, email `digest`, push on.
  - All four texts exist.
- **Isolation-jobs entries** are present for both schedules.
- **THIRD_PARTY.md and copied code.**
  - THIRD_PARTY rows exist for the two ported files.
  - `routes.ts`, `reconcile.test.ts` and `notify.test.ts` are new code.
  - Nothing is copied from n8n or the SPEC section 4 projects.
- **Frozen files.** No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`)
  was changed by the step or by this review.

## Changed by this review

- `packages/server/src/inbox/sweep.ts`: `queuedSlice` replaces `splitByRecord`, and `candidates`
  takes an optional type id.
- `packages/server/test/inbox/sweep.test.ts`: one new test.
- `autobuild/FABLE_OWED.md`: the TINBS12 row the brief asks for.

## Commands run after the changes

- `pnpm test packages/server/test/inbox/sweep.test.ts packages/server/test/inbox/reconcile.test.ts packages/server/test/inbox/notify.test.ts`: 21 passed.
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/notifications packages/server/test/inbox`: 30 files, 429 tests passed.
- `pnpm verify`: `Test Files 683 passed | 15 skipped`, `Tests 25729 passed | 24 skipped`, `verify: ok`, exit 0.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (1232 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 106 of 106; tenant jobs covered 20 of 20)`, exit 0.
