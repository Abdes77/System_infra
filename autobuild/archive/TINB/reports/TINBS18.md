STATUS: DONE

# TINBS18: the inbox.send job (per-part keys, threading, suppression)

## Done when

- `pnpm verify` exits 0. I ran it in the background. Log tail:
  `Test Files  675 passed | 15 skipped (690)`, `Tests  25575 passed | 24 skipped (25599)`, `exit 0`.
- `pnpm test packages/server/test/inbox/send/job.test.ts` (short form, 10 replies) gives `Tests  23 passed (23)`.
  `INBOX_KPI=1 pnpm test packages/server/test/inbox/send/job.test.ts` gives `Tests  23 passed (23)`.
  The KINB3 reading (`--silent=false`):
  `KINB3 {"replies":100,"parts":300,"runs":700,"attempts":600,"sentTwice":0,"lost":0}`.
  Each part's run dies once after the channel took the part and before its id was stored, and once after its id was stored. Runs alternate between a retry of the same event and a re-queue with a new event id. Every key `inbox.send:<id>:<part>` reaches the channel once. A part whose id was stored is never handed to the channel again: 600 attempts, which is 2 per part. All 300 parts are stored and every row ends `sent`.
- The four named behaviours, as cases in `job.test.ts`, all passing:
  - **Suppressed address:** "an address on the suppression list ends failed/suppressed with no SMTP connection". The row ends `failed`/`suppressed`, `openSmtp` is called 0 times, nothing is sent and no part is stored.
  - **Email threading headers:** "sends through the mailbox's SMTP in the customer's thread". `In-Reply-To` and `References` are the customer's Message-ID, `Subject: Re: Roof leak`, the envelope goes from the inbox to the customer, and the row's `external_id` equals the sent `Message-ID`. A second reply is checked too.
  - **Re-queued message:** "a run cut off after a part was stored: a re-queued message (new event id) sends no part twice". There is also the duplicate-window case and KINB3.
  - **The lead moves to the top:** "moves the conversation and the lead to the latest message …; the lead goes to the top". It checks `inbox_lead_state` order, the records' `last_message_at`/`last_message_preview`/`last_channel`, and the thread's `last_outbound_at`/`last_message_at`.
- `pnpm test packages/server/test/isolation/jobs.test.ts` gives `Tests  21 passed (21)`. The verbose run shows
  `✓ … tenant job inbox.send: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed`.
- `pnpm kpi:k1 --gate` (run in the background) gives `K1: 0 leaks (1163 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 88 of 88; tenant jobs covered 18 of 18)` and `exit 0`.

## What was built

- `packages/server/src/inbox/send/job.ts`: the job `inbox.send` (`sendJob`, queue `interactive`, feature `inbox.core`) with `runSend`, `claimSend`, `hasPendingPredecessor`, `checkGates` (channel status and email limit), `createEmailSendThrottle`, `sendPart`, `markSent`, `markSendFailed`.
  - Each part's provider id is stored in its own `commitChange(ctx.db, …)` before the next part is sent. The key is built from the stored message id, not from `ctx.idempotencyKey`.
  - The run ends with one `ctx.commit`.
  - The conversation and lead fields go through `inboxRecords` (the system store, bound types only).
  - The duplicate-window comment for SMTP is at the head of the file.
  - The channel's secret box is opened only here, through `openChannelSecrets`.
  - Test seam: `sendHooks` (`testTransport`, `afterSend`, `afterPart`).
- `send/prepare.ts`: `prepareSend`, `textToHtml`, `optionsAsText`, `createEmailComposer`, and the email threading rebuilt from the conversation's stored Message-IDs. The suppression check (`checkEmailSuppression`) runs before any SMTP connection.
- `send/deliveries.ts`: `recordParts`, `applyDeliveryStatus`, `nextOutboundStatus`, `aggregateStatus`, `applyHeldStatuses`. TINBS10's `signals.ts` uses `applyDeliveryStatus`.
- `send/failures.ts`: the codes (`SEND_ERROR_CODES`, `safeCode`, `SendRetryError`).
- `inbox/jobs.ts` registers the job. `test/isolation-jobs/inbox.ts` has the `inbox.send` entry.
- `THIRD_PARTY.md` has 5 rows (owner's own code, commit 5e75fe3…). `docs/DECISIONS.md` has 3 lines.

Rule 14/15: the code is ported from the owner's repository (rule 15). Nothing generic needed a search: the RFC 5322 threading reuses this repo's ported `email/thread.ts` (`replyReferences`, `replySubject`), and the email adapter (`buildEmail`, `outboundMessageId`) was already in place.

## Deviations

- **The claim is a lease** (`sending` plus `updated_at`, 120 s) rather than a run id in the payload, because the table allows a payload only in `staged`/`draft`.
  - A younger claim makes the run return `again` until it runs out.
  - Only a passing send failure gives the claim back (`queued`, the code kept). Other errors leave the lease, so a run that died mid-send is not doubled at once.
  - The order check runs before the claim and returns `again` (2 s). A predecessor queued more than 15 min ago no longer blocks.
- **On the last attempt a passing failure ends `failed` with its code.** This replaces the source's `onFailure`.
- **The run order differs from the source:** I read the binding before the claim, so a stale binding leaves the row untouched.
- **Delivery statuses work within the schema:** `inbox_message_parts.state` allows only `sent`/`failed`, and there is no table of waiting statuses.
  - A `failed` that arrives during the send is kept on the part and applied by the finish.
  - A `delivered`/`read` that arrives then returns the outcome `retry`, meaning the caller should have the provider redeliver it.
  - A split message is `delivered`/`read` when its last part is.
  - An unknown id is `retry` while a send of that channel is running, otherwise `ignored`.
  - This affects TINBS10, which must map the `retry` outcome.
- **The email throttle has no counters table.** It counts the mailbox's outbound rows of the UTC hour and day, including claims under way. The source's defaults are constants: 60 per hour and 400 per day for AI and system emails; a member's reply is never held.
- **The email composer sends the text as written.** There is no greeting, sign-off, quote or copies, because the inbox has no such settings. `fromName` comes from the channel.
- **Sent and failed have their own events** (`inbox.message.sent`, `inbox.message.failed`; ids and a code only). I did not emit `inbox.message.stored` for outbound messages.
- **Stuck rows wait for TINBS12's sweeper.** A non-send error on the last attempt leaves the row `sending`.
- **The test channel has no adapter of its own yet.** The job sends through `sendHooks.testTransport` when it is set, otherwise through the registered adapter (TINBS10's).

## Skipped

- None. There is no live check: the test channel and the fake and local mail transports cover it. The live mailbox check stays with TINBS08's `docs/HUMAN_TODO.md` line.

UI deferred: none. This step has no screen.
