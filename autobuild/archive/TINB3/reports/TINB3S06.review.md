# TINB3S06 review (independent; the builder's report was read only after the findings below)

## Problems found

1. **MUST (fixed): the sweeper's lost-draft slice looped forever and hid lost drafts.**
   `lostDrafts` in `packages/server/src/inbox/sweep.ts` read the oldest `SWEEP_BATCH + 1` AI drafts older than 5 minutes, then checked their records. Drafts waiting for a member's approval keep their records and never move. So a tenant with more than 200 pending AI drafts got `more: true` on every run: the sweep answered `again` after 1 second for as long as those drafts existed. A lost draft newer than those 200 was never found, so its conversation stayed "answered" with nothing drafted. The TINBS12 review fixed the same pattern for queued rows.
   Change: `lostDrafts` now reads the drafts page by page (oldest first, keyset on `updated_at, message_id`). It stops when `SWEEP_BATCH` drafts without a record are found or no drafts are left. It reports `more` only for a full batch of lost drafts, which that same run deletes, so the sweep always makes progress.
   Test: `packages/server/test/inbox/ai/reply.test.ts`, "the sweeper finds a lost AI draft behind more than a batch of pending ones and does not loop on them". It sets up 201 pending AI drafts with records and one newer lost draft. The lost draft is deleted and repaired (turn `failed`, `handled_through_seq` back to 0, `job.inbox.reply` queued once), and the sweep returns no `again`, then or on a second run. Against the old `sweep.ts` this test fails with `expected { again: { afterSeconds: 1 } } to be undefined`.
   Added a line in `docs/DECISIONS.md`.

2. **Low (not changed): `undoQueued` in `reply/job.ts` reaches wider than one turn.** It repairs every turn of the conversation whose message row is gone, not only the current run's turn. Today the only paths that delete such rows are `queueOutbound`'s `release` and the sweeper, and the sweeper repairs in its own change, so this does no harm now. A later step that deletes AI draft rows (for example a member discarding a draft, TINB3S08) should use `skipped`, or this function should be narrowed to the run's turn id.
   A related crash window is still open. If the process dies after `release` deletes the row and before `undoQueued` runs, the turn is left without a row and nothing repairs it until the customer writes again. This needs a store refusal and a crash at the same moment. It is outside the crash points the brief lists.

3. **Low (not changed): the repair resets `handled_through_seq` to `seq - 1`, not to its value before the turn.** When one turn answered several messages, the retried turn marks only the newest one as "unanswered". The full history still reaches the model through `leadTimeline`, so nothing is lost. This is recorded in the builder's DECISIONS line.

## Checked, no problem found

- **Tenant isolation.** Every read and write goes through `ctx.db` or `inboxRecords(ctx.tenantId)`. The conversation id comes only from the event, is checked as a UUID, and is trusted only as the thread row of the run's tenant. The context reads the conversation's own lead and that lead's conversations only (`leadTimeline`), so no other lead's messages get in. No tool takes an id; the actions (`handOver` and the outcomes) use the claim's conversation. The isolation-jobs entry covers events that name ids from B and C.
- **No model call inside a transaction.** The claim commits before the model is called. The context is built from separate reads, and the commit runs after the model returns. The test's counting wrapper is on the job's own db object plus a pre-commit check limited to the test tenant (no server-wide view).
- **`within` leaves old callers unchanged.** `options` defaults to `{}`, and every use is `within?.`. `outbound.test.ts`, `send/**`, `sweep.test.ts` and `ingest.test.ts` pass unchanged. For a draft, `check` runs inside step 1's change, before `apply`.
- **No double answer.**
  - The claim takes `for update` with a lease. The commit re-checks the pause and `handled_through_seq < S` under the row lock.
  - The repair resets `handled_through_seq` only while it still equals the turn's `seq`, and marks the turn `failed` exactly once.
  - A failure in step 3 leaves the row and record in place, so the repair does nothing and the sweeper sends the message.
  - On the last attempt, `recordFailure` writes nothing when the turn was already answered.
- **Ported, not duplicated.** The code reuses `queueOutbound`, `leadTimeline`, `inboxRecords`, the sweeper, `again`, and the send job's adapter and channel context; there is no second copy.
- **Licences.** `THIRD_PARTY.md` has a row for each adapted file, with the owner's repository, branch, commit and licence "owner's own code". Nothing comes from n8n or the SPEC section 4 projects.
- **Frozen files.** None changed: no `packages/*/test/contract/**` or `docs/contracts/**` file is in the diff. `packages/server/test/inbox/kpi.test.ts` changes only in the grant line.
- **Stubs and tests.** There are no stubs. The tests assert real rows, events and model calls; none is weakened.
- **`autobuild/FABLE_OWED.md`.** Appended the line the brief asks for.

## Commands run

- `pnpm test packages/server/test/inbox/ai/reply.test.ts packages/server/test/inbox/ai/kpi.test.ts packages/server/test/inbox/outbound.test.ts packages/server/test/inbox/sweep.test.ts packages/server/test/inbox/send packages/server/test/inbox/ingest.test.ts packages/server/test/inbox/kpi.test.ts packages/server/test/isolation/jobs.test.ts`: 9 files, 139 tests passed.
- `pnpm verify`:
  - First run: one failure in `packages/server/test/connectors/call.test.ts`, "takes an exclusive lock…", Postgres `40P01` deadlock while other test files ran in parallel. It is unrelated to this step and passes alone (22/22).
  - Second run: `verify: ok in 648.5 s`, exit 0 (900 files passed).
- `pnpm kpi:k1 --gate`: not run again. The fix only changes how the sweeper reads its own tenant's drafts and adds no isolation surface; `isolation/jobs.test.ts` passes.

## Files changed by this review

- `packages/server/src/inbox/sweep.ts` (`lostDrafts`)
- `packages/server/test/inbox/ai/reply.test.ts` (one test, plus the `SWEEP_BATCH` import)
- `docs/DECISIONS.md` (one line at the end)
- `autobuild/FABLE_OWED.md` (the line the brief asks for)
