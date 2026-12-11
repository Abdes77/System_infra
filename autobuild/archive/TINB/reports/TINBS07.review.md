# TINBS07 review

## Problem found and fixed

1. **A retry after step 2 could pick the wrong lead (medium: correctness, exactly-once).**
   `assignIds` in `packages/server/src/inbox/ingest.ts` checks whether an earlier run already
   assigned the ids. When it had, the code took the lead of the *thread's* identity
   (`inbox_threads.identity_id`) instead of the lead of the message's own identity. For an
   email thread that another sender started, this goes wrong:
   - An uncut run uses the second sender's lead.
   - A retry of a run cut off after step 2 used the first sender's lead.

   As a result the second sender's lead record was never created (its id stayed on the identity
   with no record). Its `channels` and `last_message_*` were never set, and the unread count went
   to the wrong lead's `inbox_lead_state`.

   **Fix:** the "already assigned" path now reads the identity by the message's own
   `(channel_id, external_id)`, which is the identity the first run upserted and resolved. So a
   retry uses the same lead as the first run.

   **Test:** added "a retry of a message in an email thread another sender started keeps the
   message's own lead" in `packages/server/test/inbox/ingest.test.ts`. Without the fix it fails
   (1 lead instead of 2); with the fix it passes.

## Checked, no change needed

- **Order of the steps.** Ids are assigned first, in one `commitChange(ctx.db, …)`. It takes
  sorted `pg_advisory_xact_lock` locks on each key, the identity and the email thread, then
  locks and re-reads the staged row. The thread row is written before the conversation record.
- **Command ids.** Each create has its own command id: the lead uses the identity's
  `lead_command_id`, the conversation uses the row's `conversation_command_id`, and the message
  uses the row's `command_id`. Each create calls `store.get` first. A parallel create, or a
  deleted record (`id_taken` / `NotFoundError`), is handled in `createOnce`.
- **Only one `ctx.commit`.** It is the last write (`finish`), or the end of a skipped run
  (`skip`). `detachGone` and step 2 use `commitChange`. The cut-off tests show that a retry of
  the same event finishes the work: `runJobsUntilIdle` gives `failed`, then `done`.
- **The staged row is the only input.** The event gives only a `messageId`, checked as a UUID.
  Everything else comes from the row, read again inside the tenant.
- **Payload cleared.** `payload` is set to null in the same transaction that sets `stored` (and
  `skipped`).
- **Only bound types are written.** All record writes go through `inboxRecords(...).store`,
  which refuses type ids that are not bound. A stale binding throws before any write, and the
  row stays `staged` (tested).
- **Lead resolution stays in one tenant.** Every statement uses `tx.tenantId`, and the lock names
  include the tenant id. Tested at the `resolveLead` level and through a full ingest.
- **Isolation.** The isolation entry passes (`tenant job inbox.ingest: …`).
- **Brief details.** Keys come only from what the channel proves, never from the message text.
  Email is lower-cased and phone is E.164. `libphonenumber-js` 1.13.17 is MIT, was published on
  2026-11-19 (21 days ago) and is pinned exactly. The `multiple_leads` line is in the step
  report.
- **Subject and preview.** The subject follows SPEC (email subject, else the first 80
  characters, else the catalog). The preview is at most 200 characters.
- **`THIRD_PARTY.md`.** Both copied files have rows (owner's own code). Nothing was copied from
  n8n or from the projects in SPEC section 4.

## Known limit (not changed)

If a member deletes a *message* record between steps 3 and 5 of its own ingest, the create
fails again on every retry. This needs a delete in a window of milliseconds, and the row stays
`staged`, so nothing is lost.

## Frozen files

The step changed no frozen contract file.

## Commands run after the fix

- `pnpm test packages/server/test/inbox/ingest.test.ts packages/server/test/inbox/leads-resolve.test.ts`:
  2 files, 24 tests passed.
- `pnpm test packages/server/test/isolation/jobs.test.ts`: 19 passed, including
  `tenant job inbox.ingest:`.
- `pnpm verify`: `Test Files 671 passed | 14 skipped`, `verify: ok`, exit 0.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (1161 cases, 0 failed; … tenant jobs covered 16 of 16)`,
  exit 0.

## Also

As the brief asks, I appended the review row for TINBS07 to `autobuild/FABLE_OWED.md`.
