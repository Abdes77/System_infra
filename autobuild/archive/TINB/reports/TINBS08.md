STATUS: DONE

Step TINBS08: email poll schedule, channel error state, `inbox.channel.error`, live check.

## Done when

1. `pnpm verify` exits 0. I ran it in the background: `verify: ok`, `exit=0`, with 672 test files passed and 15 skipped (25535 tests passed). The vitest part took 499 s. Its output includes `live inbox-email: skipped`.
2. `INBOX_KPI=1 pnpm test packages/server/test/inbox/email/poll.test.ts` gives `Test Files 1 passed (1)`, `Tests 8 passed (8)`, 6.7 s. The KINB2 case loads 200 fixture messages into the fake IMAP folder. It then checks:
   - The first run reads exactly 50 messages and returns `{ again }`. The cursor is `{uidvalidity:'1', last_uid:50}`.
   - A forced restart: a run is cut off by a throw after its 7th message. 57 rows and cursor 57 remain.
   - A UIDVALIDITY change: the folder becomes UIDVALIDITY 2 with renumbered UIDs.
   - It polls until no `again` is returned. Then there are 200 rows with 200 distinct ids (0 lost, 0 duplicates), and every Message-ID of the load is present.
   - The 30 auto-reply and bulk fixtures are all `skipped`. 170 messages are `staged`, with 170 `inbox.message.staged` events.
   - Separate cases: a wrong password sets `error` / `imap_auth_failed` and notifies the administrators once (a repeat failure writes nothing). A later success sets `active` with `last_ok_at`, and a new failure notifies again. No password appears in channel rows, audit rows, the outbox or notifications.
   - Further cases: the 7-day window after a new UIDVALIDITY (5 recent messages read, 10 older ones not), the time budget and a cancelled signal, a secret box that does not open (`secrets_unavailable`), a paused channel left alone, and the same flow over the real local IMAP server through the mail socket.
3. `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/notifications` gives `Test Files 12 passed (12)`, `Tests 194 passed (194)`.
4. `pnpm kpi:k1 --gate`, run in the background: `K1: 0 leaks (1162 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 88 of 88; tenant jobs covered 17 of 17)`, exit 0.
5. `env -u INBOX_LIVE_IMAP_HOST -u INBOX_LIVE_SMTP_HOST -u INBOX_LIVE_USER -u INBOX_LIVE_PASSWORD pnpm test:live inbox-email` prints `live inbox-email: skipped`, `Test Files 1 skipped (1)`, exit 0. `pnpm check` gives `check ok: … env-example …` (all 27 checks).
6. `pnpm verify` stays within its time: the short KINB2 form (60 messages, 9 automatic) runs without `INBOX_KPI=1`, and the whole poll file takes about 5 s. The 200-message form runs only with `INBOX_KPI=1`.

## What was built

- `packages/server/src/inbox/email/poll.ts`: the `pollEmail` handler, `processEmail`, `resolveThread`, `storedMessageId`, `uuidFrom`, `ownSentCopy` and the `pollHooks` test seam.
  - The password is opened only inside the job, with `openChannelSecrets`. Failures are stored as codes only.
  - Each message's cursor moves in the same `commitChange` that stages it (`stageInbound` with `alsoApply`) or skips it.
  - The run ends with one `ctx.commit` for the channels' state, plus `notify(inbox.channel.error)` when a channel changes to `error`.
- `packages/server/src/inbox/jobs.ts` registers the job and the schedule `inbox.email.poll` (60 s, queue `automation`, feature `inbox.email`).
- `notifications/kinds.ts` defines `INBOX_CHANNEL_ERROR` (feature `inbox.core`; inbox on, email instant, push off). Its four texts are in `notifications/locales/en.json`.
- Also changed:
  - the isolation-jobs entry
  - the `fixtures.ts` load helpers
  - the live test
  - the five `.env.example` lines
  - HUMAN_TODO 9.TINB-1
  - two `THIRD_PARTY.md` rows
  - five `docs/DECISIONS.md` lines

## Deviations

- `packages/server/src/inbox/stage.ts` (TINBS07's file) gained the option `StageOptions.alsoApply(tx)`. Without it the cursor cannot move in the same change that stages. A message that was staged before moves the cursor with the next change or the final `ctx.commit`.
- A channel with no cursor yet starts at the folder's next message, as the source does. Only a new UIDVALIDITY reads the last 7 days again. That window is found by a binary search over UIDs using the Date header, because the port has no SEARCH.
- Messages that are not a customer's are written as `skipped` rows with the reason in `error_code`, including bounces, own sends, internal mail and unreadable or too-large mail. In particular, an automatic reply inside a known thread is also skipped (as the brief says), not stored as the source did.
- `ownSentCopy` matches only on the Message-ID of outbound messages and their parts. The Sent folder is not read, so the content and provider-id matching was dropped.
- The run ends with at most one `ctx.commit`, and none when nothing changed (`last_ok_at` is refreshed every 5 minutes or when there is mail). This avoids writing an audit row every minute per mailbox.
- Every mail failure sets `error`, including a timeout: `imap_<code>`, `mail_host_<code>`, `secrets_unavailable`, `secrets_invalid`, `settings_invalid`.
- The live test also requires `ERP_LIVE=1`, which `pnpm test:live` sets, as the pdf and fx checks do. Its message comes from the mailbox itself, so it is staged as `skipped` (`internal`).
- Rule 14: no search was needed. This is a port under rule 15 from the owner's repository at commit 5e75fe3, and no new package was added.
- Rule 16: no screen was built or deferred by this step. The channel-error display belongs to the inbox screens already listed for TINBS16.

## Skipped

- The live mailbox check `pnpm test:live inbox-email` was not run, because no test mailbox exists. The entry is `docs/HUMAN_TODO.md` 9.TINB-1: an IMAP and SMTP test mailbox, `INBOX_LIVE_IMAP_HOST`, `INBOX_LIVE_SMTP_HOST`, `INBOX_LIVE_USER`, `INBOX_LIVE_PASSWORD`, then `pnpm test:live inbox-email`.
