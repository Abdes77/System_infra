# TINBS08 review

Reviewed: `git diff 4bf196f2..a6eeedfd` (poll.ts, jobs.ts, the `alsoApply` option of stage.ts, the
notification kind and its texts, isolation entry, poll and live tests, fixtures, `.env.example`,
`docs/HUMAN_TODO.md`, `THIRD_PARTY.md`, `docs/DECISIONS.md`).

## Problems found and fixed

1. **A message with a very long Message-ID blocked the mailbox for good. Serious (availability, and anyone outside can trigger it).**
   A Message-ID, In-Reply-To or References id longer than about 2.7 kB that does not compress
   (random text) is used as a key of the unique btree indexes `inbox_messages_external_idx` and
   `inbox_threads_external_idx`. The insert failed with `index row size … exceeds btree
   maximum`, the run threw, the cursor never moved past that UID, and every later run failed on
   the same message. So one crafted email stopped all inbound mail of the channel.
   Fix: `withIndexableIds` in `packages/server/src/inbox/email/poll.ts`. When an id is longer than
   `MAX_ID_BYTES` (900 UTF-8 bytes), it is replaced by a stable digest id
   (`<long-<uuid>@domain>`). Because the digest is stable, a re-read (new UIDVALIDITY) is still
   deduped and replies that name the id still thread with it.
   Test: "a Message-ID or References too long to index neither fails the run nor holds the
   mailbox up". It failed before the fix with the PostgreSQL index error.

2. **After a new UIDVALIDITY, the whole folder was read again when its oldest message had no usable date. Medium.**
   `restartAfter` probed only the message at the probed UID. When the oldest message was over
   10 MiB, had no Date header or had an unreadable one, the probe counted it as recent and
   returned 0. The poll then staged every old message in the mailbox as new customer mail, which
   breaks "restarts from the messages of the last 7 days".
   Fix: a probe now looks past up to `DATE_PROBE` (5) undated messages to the next dated one.
   Only when none of them has a date does it still count as recent.
   Test: "after a new UIDVALIDITY, an oldest message without a usable date does not make it read
   the whole folder". It failed before the fix: 13 messages were staged instead of the 3 recent
   ones.

3. **A missed `inbox.channel.error` notification in a race. Low.**
   `finishRun` read the administrators only when the status loaded at the start of the run was
   not `error`. Whether to notify, however, was decided by the status read `for update` inside the
   change. If another job (the reconcile) set the channel `active` between the two reads, a
   failing run turned it `error` and called `notify` with no recipients.
   Fix: the administrators are read whenever a failed channel is written. The state inside the
   change still decides whether to notify.
   Test: "notifies when the channel turned active meanwhile (the reconcile) and this run finds it
   failing". It failed before the fix.

## Checked, no change needed

- **Box-owner binding:** the password is opened only in `pollChannel`, with `openChannelSecrets`
  (id, kind, external id, stored settings). It is passed only to `openChannelMailbox`.
- **No password or server text in any output:** failures become codes through `mailErrorCode`
  (`MailSocketError`/`EgressError` codes are fixed enums, and mail-socket's `mailError` keeps no
  server text). No password or server text reaches a row, a notification subject, an audit row or
  a job failure. The test grep for the password covers channel, outbox, notification and audit
  rows.
- **Cursor:** it moves in the same change that stages or skips each message (`alsoApply` runs
  only after the insert succeeded). Positions with no staged message (first run, duplicates,
  gone messages, the UIDVALIDITY restart point) are written by the run's one `ctx.commit`. The
  cursor never moves backwards within a UIDVALIDITY.
- **Cut-off retry:** a run cut off mid-way is retried without losing or duplicating a message,
  proven by KINB2 with the cut-off hook.
- **Run limits:** 50 messages and `again`, the time budget and `ctx.signal`, the notification
  only on a change of state, and `active`/`last_ok_at` on recovery are all covered by honest
  tests.
- **Wiring and records:** the isolation entry, the kind defaults (inbox on, email instant, push
  off, feature `inbox.core`), the `.env.example` lines, the HUMAN_TODO line, the live test's
  skip line, and THIRD_PARTY rows for the ported files (owner's own code, nothing from n8n or
  SPEC section 4) are all in place.
- **Frozen files:** no frozen contract file changed (`packages/*/test/contract/**` and
  `docs/contracts/**` are untouched).

## Commands run (after the fixes)

- `pnpm verify`: exit 0, `verify: ok`.
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/email/poll.test.ts`: 11 passed.
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/notifications`:
  194 passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, tenant jobs covered 17 of 17.
- `env -u INBOX_LIVE_… pnpm test:live inbox-email`: exit 0, prints `live inbox-email: skipped`.
- `pnpm check`: ok, including env-example.
