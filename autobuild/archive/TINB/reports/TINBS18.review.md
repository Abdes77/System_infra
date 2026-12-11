# TINBS18 review: the inbox.send job

Reviewed the brief and diff 07fd3fbc..98510686 (`inbox/send/{job,prepare,deliveries,failures}.ts`, `inbox/jobs.ts`, `test/inbox/send/job.test.ts`, `test/isolation-jobs/inbox.ts`, THIRD_PARTY rows, DECISIONS lines). I also read the context code: `packages/jobs/src/run.ts` (ctx.commit, retries, `again`, the time limit), `commitChange`, the email adapter (Message-ID taken from the idempotency key), `checkEmailSuppression`, `openChannelSecrets` and the `inbox_message_parts` migration. I formed my findings before looking at the builder's report.

## Problems found

1. **Medium (correctness, exactly-once): a part's id could go unstored and the next part was still sent.**
   `storePart` swallowed any failure of its `commitChange` and the loop went on to the next part. That breaks the brief's invariant: each part's provider id is stored before the next part is sent. If the database refused the store and the run later died, every unstored part was resent. With a channel that has no idempotency key (SMTP today; WhatsApp and Messenger in TINB2), each of those resends is a duplicate, so the duplicate window grew from one part to many.
   Fix (`packages/server/src/inbox/send/job.ts`): `storePart` now returns whether the store worked. If it failed and a later part is still unsent, the run throws `PartNotStored` (a fixed message, code `inbox_send_part_not_stored`). The claim then runs out, and the retry resends only that one part, with the same key. If it was the last part, the run goes on as before, and the finish's `ctx.commit` records it along with the others.
   Test added in `packages/server/test/inbox/send/job.test.ts`, "a part whose id cannot be stored stops the run before the next part; a last part is recorded by the finish". It uses `registerPreCommitCheck` to refuse the first part store once. It checks that part 1 is not sent, that the retry sends each key once, and that a one-part message still ends `sent` with its part recorded. Without the fix this test fails.

2. **Low (correctness): the email throttle's day count.**
   The day count was `count(*)` over a `left join`, so a mailbox with no outbound rows counted 1. I changed it to `count(m.message_id)`. Nothing changes in practice: the limit is 400, and the result is exact once there is at least one row. That is also why there is no test for it.

3. **Trivial (test comment):** one comment in the email test said the second reply's References include "our first reply". The assertion, which is correct under RFC 5322, says they do not. I reworded the comment and left the assertion as it was.

## Checked, no change needed

- **Keys come from the stored message id:** each key is `inbox.send:<message_id>:<part>`, and `ctx.idempotencyKey` is never used for a key.
- **Stored parts are skipped** on a retry and on a re-queue with a new event id.
- **The claim is a lease.** A young claim answers `again`. Only a passing failure or a gate hold gives the claim back. Two claims at once are serialised by the conditional update.
- **The time-limit path:** `checkCut` runs before each part, and `ctx.commit` is refused after the cut. The duplicate window of a slow SMTP send that outlives the claim is written down in the comment.
- **Suppression comes before any SMTP connection:** `prepareSend`, before the gates and before `openChannelSecrets`. The test counts `openSmtp` calls.
- **The email Message-ID** comes from the per-part key, so a resend carries the same id, and it is stored as `external_id`.
- **System store:** used only for the bound types (`inbox_message`, `inbox_conversation`, `lead`).
- **Secrets:** the secret box is opened only in `job.ts`.
- **Nothing sensitive leaves the job:** codes go through `safeCode`, `SendRetryError` carries a code only, and events and audit rows hold ids and codes only. The job has no logs.
- **Isolation:** the `inbox.send` entry exists and passes.
- **Licences:** a THIRD_PARTY row exists for each ported file, and nothing was copied from a disallowed source.
- **No frozen contract file** (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step. No UI was built.

## Commands run (after the fixes)

- `pnpm verify`: `verify: ok`. Exit 0; 675 test files passed, 15 skipped.
- `pnpm test packages/server/test/inbox/send/job.test.ts`: 24 passed.
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/send/job.test.ts`: 24 passed (KINB3 with 100 replies).
- `pnpm test packages/server/test/isolation/jobs.test.ts`: 21 passed, including "tenant job inbox.send: …".
- `pnpm kpi:k1 --gate`: K1 0 leaks, tenant jobs covered 18 of 18. Exit 0.

## Other

- As the brief asks, I appended the TINBS18 row to `autobuild/FABLE_OWED.md`.
