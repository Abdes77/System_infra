STATUS: DONE

# TUI26, second part (S06, S04c, S04b): the independent review

Reviewed at c0ee962818, in a worktree of its own, by a reviewer that did not see the work being built. The
code was judged, not the reports. No product file was changed: each finding is for the next step.

## Verdict

**May land, with three conditions.** No MUST was found: no path was found on which a paying customer is
shut or deleted, on which a told day comes earlier, on which money moves wrongly, or on which a workspace
whose removal has begun is opened again.

Conditions:

1. The database suites of the second part and the whole run (`pnpm verify`) pass with its bundle. This
   review ran none of them (see "Not checked").
2. `lifecycle.auto_delete` stays off for every workspace until the list in docs/RUNBOOK.md, "What is not
   closed yet", is closed, migration 6000 (phase `names` in `billing_deletion_begun` and in
   `tenant_settles`) included. Those points are known and are not findings here.
3. Finding 1 is repaired, or taken on with a DECISIONS line, before the switch is turned on for a customer.

## Findings

### 1. SHOULD: the late end of a subscription left behind starts the end of a workspace that is over anew

- Where: `platform.subscription_end`, packages/db/migrations/platform/5993_paid_invoice.sql lines 75 to 82
  (`last_day` is `max(d.day)` over every subscription, one that was given up included; only `hold_day`
  leaves it out); its reader `platform_api.workspace_end`,
  packages/db/migrations/platform/5999_hold_after_closing.sql; the notice key `ended:<day>`
  (packages/db/migrations/platform/5991_workspace_end_sweep.sql, 5997_closing_end.sql); the withdrawal of
  an old deletion, packages/server-admin/src/lifecycle/auto.ts lines 215 to 237.
- Steps (run in a database of my own, every platform migration applied, inside `begin ... rollback`):
  1. A workspace has two subscriptions. One was cancelled to the end of its period and ended 100 days ago
     (`canceled`, `cancel_at_period_end`). An older one was left behind `unpaid`, its period ended 80 days
     ago, its debt was heard of before (`billing_end_checks.debt_heard_at`).
  2. `workspace_end` answers: `gone_at` 80 days ago, `delete_at` in 10 days. `billing_advance` stores
     `shut`; the notice `ended:<day 100 days ago>` is claimed and sent. An automatic deletion is queued
     and its mail named its day.
  3. The subscription left behind ends today (`auth_subscription_save` with `canceled`, `ended_at` now),
     with an end that was asked for or without one: both were tried. Staff who tidy up at Stripe before
     the day do exactly this; so does any late end by Stripe.
  4. `workspace_end` now answers `ended_at`, `open_until` and `gone_at` = now and `delete_at` = now + 90
     days. `billing_notices_claim` claims a second notice, `ended:<today>`, although the stored state is
     still `shut` since the first day.
- Effect: the customer reads a second mail "Access to ... has ended", with "Access ended on <today>",
  which is not so: it ended more than three months before. The deletion whose day a mail named is no
  longer due: by reading, the hourly part withdraws it as older than `gone_at`, queues a new one 90 days
  later and tells that day again. Nobody is deleted early and no money moves; the direction is the safe
  one. But a told day does not hold, the data is kept a quarter longer than the customer read, and
  one such end per subscription left behind is enough.
- Remedy: the end of a subscription that charged nothing any more (`unpaid` or `paused` when it ended,
  `period_unpaid` in `billing_end_checks`) names no later day for a workspace that another subscription
  had ended before: in `last_day`, count such a row by `least(its end, the day the workspace was over)`,
  as `hold_day` leaves it out already; and claim no second `ended` notice while the stored state stays
  `shut` with the same `state_since`.
- Test that is red before: packages/db/test/platform/ended-workspace.test.ts, a new case "the late end of
  a subscription left behind, in a workspace that is shut, leaves its days and sends no second mail":
  plant step 1 and 2, save step 3, expect `gone_at` and `delete_at` as before and no row
  `ended:<today>` in `platform.billing_notices`.
- Not run: the job that sends the mail (only the claim), and the hourly part (read only).

### 2. LOW: "Kept until" beside a deletion that failed after it removed

- Where: packages/server-admin/src/auth/subscription-end.ts lines 36 to 48 (`keptOf`): `keep` is left
  out only while a deletion in state `running` has `filesRemoved` or a phase that has begun.
- Steps: a deletion removes files or rows and then ends `failed` (its tries are used up in `purge`).
  `tenants.get` sends `keep` again; the page of the customer and the dialog of the deletion show "Kept
  until <day>".
- Effect: staff read that data is kept which is partly gone, and may say so to the customer. Opening
  again is refused for such a workspace, so nothing follows but the wrong words.
- Remedy: ask for `o.state in ('running', 'failed')`, as `BEGUN` in
  packages/server-admin/src/procedures/reopen.ts does.
- Test that is red before: packages/server-admin/test/tenants (the case of `tenants.get` beside a
  deletion): a `failed` delete operation with `cursor.filesRemoved` set, expect no `keep`.

### 3. LOW: a later end is taken for a workspace the deletion has closed at its line

- Where: packages/server-admin/src/procedures/overrides.ts, `setGrace` (line 323) and `setStage`
  (line 385), through `changing` (line 233): nothing asks whether a deletion is past its line.
- Steps: the deletion of a shut workspace commits its line (status `closed`, the mark). Staff, whose
  page was loaded before, give a later end. The tenant lock puts the two in order; staff's change comes
  second, is saved and audited, and answers without an error. The deletion goes on: what it asks after
  the line is whether something was bought, not whether staff gave a date.
- Effect: in a window of seconds (longer where the deletion waits at its line) staff read "saved" for
  an end that changes nothing. Before the line the same change ends the deletion `not_closed`, which is
  right.
- Remedy: in `changing`, refuse a date for a tenant with a deletion past its line (`removalBegunSql`),
  with the error a reopening gives.
- Test that is red before: packages/server-admin/test/lifecycle/ended-line.test.ts, "a later end given
  after the line is refused": run to the line, call `overrides.setStage` with a `shutUntil` ahead,
  expect the refusal.

### 4. LOW: the line's own closing and its giving back leave no audit row

- Where: packages/server-admin/src/lifecycle/delete.ts line 1249 (`beginRemoval`: status `closed`) and
  line 1144 (`openAgain`: status `active`).
- Effect: the status of a tenant changes twice with no row in `platform.staff_audit`; the only trace is
  the cursor of the operation, which the giving back clears (`closedHere`, `removalStartedAt`). After a
  deletion that was given back nobody can read from the audit that the workspace was closed for a while.
- Remedy: a note row as `billing.closing_end` is written in packages/server-admin/src/lifecycle/closing.ts
  (`lifecycle.line_closed`, `lifecycle.given_back`), in the same transaction, with an action other than
  `tenants.close`, so that `CLOSINGS_SQL` still counts staff's closings only.
- Test that is red before: ended-line.test.ts, in "given back" cases: expect the two rows.

## Looked at and found sound, by the six points

1. **A payer shut or deleted, a told day earlier.** Body of `workspace_end` in 5999 compared with 5996
   by script: only additions (a dated hold written after the closing counts for 14 days from it, or not
   at all beside an automatic deletion already under way); `delete_at` stays at or after the paid day,
   staff's dates and `gone_at` plus the days kept. Run in SQL: the line's closing and the giving back
   change neither `gone_at`, `keep_until` nor `delete_at`, send no `closed` mail while the mark stands and
   no second `ended` mail. A purchase at the line: `billing_checkout_store` (5992) reads the tenant row
   `for share` and refuses a closed one, the line holds it `for update` and compares the stored payment
   page with the one it ended; `auth_subscription_save` and `overrides.*` take the tenant lock first; a
   purchase found after the line gives the workspace back. `wait` never sets an earlier `not_before` than
   a told day. `openAgain` and staff's `tenants.close` both lock the tenant in a statement of their own
   before they count or write the closing, so a closing by staff is never taken back.
2. **Money.** A shut workspace has no subscription that charges; what is left `unpaid` is cancelled in
   `platform`. A closing sets each end with its paid period and `delete_at` waits for that day. The
   hourly part sets the end on a closed workspace that is charged and leaves one alone whose deletion is
   past its line. Advertising: `isOver` is asked before the key, `runFunds` may not charge in a workspace
   that is over, the stage is computed at the call and not read from a stored state, the winding down
   runs under the lock through `changeFunds` and `commitChange`; refunds are made from a row, look at
   Stripe first and book only what Stripe says.
3. **Opened again after removal, waiting for ever.** The giving back happens only with no `filesRemoved`,
   which a fenced checkpoint saves before anything is removed, and for a failed one only with no
   `sealedAt`, in phase `objects`, with no other deletion past its line. A reopening by staff refuses on
   the mark. Every wait has its alert (`deletion_stuck` with "stands at its line for a day",
   `deletion_names`, `deletion_refunds`, `deletion_advertising`, `deletion_untold`).
4. **Rights, audit, commitChange.** No new procedure for the client. S06 is screens over existing
   procedures with their rights (`billing.override`, `tenants.write`, `payments.refunds`) and their
   audit rows in the same transaction. `payments.refunds.open` and `cancel` now take a workspace that is
   only shut and gone: same right, logged. S04c writes through `changeFunds`.
5. **Two at once.** Tenant lock order is the same in the line, the closing, the opening, the overrides
   and the saving of a subscription. The tick writes with its lease; a cleanup that is owed keeps the
   lease and comes again. The notice asks once more whether the workspace is still gone before it mails.
6. **What is read.** The admin texts for cancelled, ended, kept until and a later end follow
   `workspace_end` and `keptOf` (but findings 1 and 2). The deletion notice of an ended workspace has its
   own words and links to the billing page.

Decided and recorded, so no finding: a closing by staff in the moments after the line keeps the day since
when the workspace was gone (docs/DECISIONS.md, TUI26S04b); 5999 answers an earlier `delete_at` than 5996
for a closed workspace with a hold written after the closing (CONTRACT line, and only staff read that
day).

## Frozen contract files and copied files

- Changed by S04b (b8ac8a7aa3, c9c8db4633): `docs/contracts/tenancy.md`, with its hash in
  `tools/contract-frozen.json`. Both changes have their `CONTRACT` line in docs/DECISIONS.md with the
  clause (row `workspace_end`, a hold written after the closing) and the reason.
- Changed by the merge 7cf5fa11cc (another chain's bundle, not this track's work):
  `docs/contracts/tenancy.md`, `docs/contracts/configuration.md`, `docs/contracts/permissions.md`; the
  merge lines stand in docs/DECISIONS.md, and the hash of `docs/contracts/tenancy.md` at c0ee962818 is
  the one in `tools/contract-frozen.json`.
- No file under `packages/*/test/contract/**` was changed by the ten commits.
- `THIRD_PARTY.md` was not changed by the ten commits, and no copied file was seen in them.

## Not checked

- No test suite, no typecheck, no lint, no `pnpm verify`, no browser and no a11y run: the shared
  databases and the browser were in use by another build. Nothing was sent to Stripe and nothing online.
- SQL was proved only in a database of my own (created for this review and dropped at its end): the two
  bodies of `workspace_end`, the line and the giving back, and finding 1. Everything else is by reading.
- No time was waited: leases, the 20 looks of a hold, the 24 hours after a failed deletion and the
  alerts after a day were read, not seen.
- Read only in part or not at all: packages/server/src/advertising/funds/refund.ts and sync.ts (whether
  the fee part of unused advertising money goes back was not established), the lifecycle files for
  documents, kept tables, open funds, open refunds and names, the lifecycle procedures, the test files
  themselves beyond their titles, and the second locale.
- The known open points (autobuild/handoff/TUI26/NOW.md and docs/RUNBOOK.md, "What is not closed yet")
  were not tried again.
