STATUS: DONE

# TINBS07 · Staging, the inbox.ingest job and lead resolution

## Done when

- `pnpm verify` exits 0. Ran it in the background (log in the session scratchpad):
  `Test Files 671 passed | 14 skipped (685)`, `Tests 25525 passed | 23 skipped`, `verify: ok`, `EXIT 0`.
- `pnpm test packages/server/test/inbox/ingest.test.ts packages/server/test/inbox/leads-resolve.test.ts`:
  `Test Files 2 passed (2)`, `Tests 23 passed (23)`. The cases:
  - the job run twice for one event writes one message: "writes the lead, the conversation and the message once with their staged ids; a second run of the same event writes nothing". It also checks a distinct command id on each of the three creates, the message's staged `command_id`, the conversation's `conversation_command_id`, `payload` cleared with `stored`, and the event `inbox.message.stored { conversationId, messageId, direction, author }`.
  - a run cut off after steps 2, 3 and 4 is finished by a retry of the same event: "a run cut off after step 2|3|4 is finished by the retry of the same event, without a second record". The `ingestHooks.afterStep` seam throws once. `runJobsUntilIdle` gives `['failed', 'done']`, the queue's own retry and not a sweeper, and the test checks one lead, one conversation, one message, unread 1, `message_seq` 1 and one stored event.
  - two events of one new person on two channels run in parallel: one lead and, per channel, one conversation. There are three rounds, each with three handlers run with `Promise.all`: test channel twice and email channel once. Lead channels end as `['email','test']` and unread as 3.
  - a blocked identity gives `skipped` (payload cleared, no record, event `inbox.message.skipped`).
  - a closed conversation leads to a new one (same lead; the old one stays closed).
  - email threading: one conversation per thread, with the email subject as its subject. A closed thread starts a new conversation that the thread's later messages join.
  - the same phone in two spellings gives one lead. No key gives a new lead, named after the identity or with `inboxText('lead.unknown')`.
  - a key held by a lead of tenant B is never found from tenant A. This is tested at both levels: `resolveLead` in a transaction, and a full ingest.
  - unread count and lead fields after three messages that run out of order: unread 3, the latest time, a 200-character single-line preview, `last_channel`, `channels`, and thread `message_seq` 3.
  - added: a stale binding fails the run with `inbox_binding_stale` and leaves the row `staged`. A conversation or lead that a member deleted is detached and the next message makes new records.
  - unit tests for key normalization (lower-case email; E.164 via libphonenumber-js; no key without a country code), for keys being filtered to what the channel proves and never taken from the text, and for several leads resolving to the most recently active one.
- `pnpm test packages/server/test/isolation/jobs.test.ts`: `Tests 19 passed (19)`, including
  `✓ tenant job inbox.ingest: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed`.
- `pnpm kpi:k1 --gate` (ran in the background): `K1: 0 leaks (1161 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 88 of 88; tenant jobs covered 16 of 16)`, `EXIT 0`.

multiple_leads: when the proven keys of a new identity name several leads, `resolveLead` takes the most recently active one (`inbox_lead_state.last_message_at` desc, then id). `candidates` gives the count, which also goes into the audit detail of step 2 as `leadCandidates`. TINB4 records the merge suggestion; this step records none. Tested in "several leads named by the keys: the most recently active is taken (multiple_leads)".

## What was built

- `packages/server/src/inbox/stage.ts`: `stageInbound(db, channel, message, options?)`. It parses the message, checks it against the channel kind and the tenant's channel row, writes the staging row (`newId()` for the message id, command id and a placeholder conversation id; message type id from the stored binding) and `inbox.message.staged { messageId }` in one `commitChange`. A repeat of the provider id, including one at the same moment, rolls back and returns `{ messageId: <first>, duplicate: true }`. A payload over 256 KiB has its text cut.
- `packages/server/src/inbox/leads-resolve.ts`: `resolveLead(tx, channel, identity, keys)`, plus `provenKeys`, `normalizeLeadKeys`, `normalizeEmailKey`, `normalizePhoneKey`, `leadLockKeys` and `PROVEN_KEY_KINDS`.
- `packages/server/src/inbox/ingest.ts`: `ingestStaged(ctx)`, which follows the brief's steps 1 to 5.
  - Step 2 runs in one `commitChange(ctx.db, …)`. It first takes sorted `pg_advisory_xact_lock(hashtextextended(…))` locks on each key, the identity and the email thread, then locks and re-reads the row. If the thread row of its conversation id exists, ids are already assigned.
  - Steps 3 and 4 use the system store. Each create uses the get-first, stored id and own command id. Updates move values forward in time only and are retried when a save conflicts.
  - Step 5 is the only `ctx.commit`.
  - Also exported: `ingestHooks` (test seam), `INBOX_INGEST_JOB` and `INBOX_MESSAGE_STORED`.
- `packages/server/src/inbox/jobs.ts`: `registerInboxJobs()` (`defineJob` `inbox.ingest`, queue `interactive`, feature `inbox.core`, `onEvent('inbox.message.staged', …)`), listed in `registerServerJobs()`.
- `packages/server/test/isolation-jobs/inbox.ts`: an entry for `inbox.ingest` with events of A and the same events naming B's record ids and C's tenant id.
- `libphonenumber-js` 1.13.17 (MIT, published 2026-11-19, 21 days old) is pinned in the catalog, used by `packages/server`, and listed in `tools/checks/pins.mjs` (major 1), because `pnpm check` refuses a catalog entry the script does not list.

Rule 14 search: phone normalization is generic, so I looked for an installed package (none) and then took the npm registry package the brief names, `libphonenumber-js` (MIT, maintained). Nothing else was searched.
Rule 15 port: the logic of the source's `packages/pipeline/src/ingest/ingest.ts` (`storeInbound`, `upsertContact`, `upsertConversation`) and the matching cases of `ingest.db.test.ts` were adapted. Most of it is new code, because the source writes its own tables in one transaction, while here records go through the record store with ids first. Two `THIRD_PARTY.md` rows were added.

## Deviations

- `resolveLead`'s first argument is the caller's `TenantWriteTx`, not a `TenantDb`, because resolution has to run under the ingest's advisory locks in the step 2 transaction. It reads the bound lead type id from `tenant.inbox_settings` itself, so the four-argument signature stays the same. Its `channel` argument filters the keys to the kinds the channel proves. Recorded in `docs/DECISIONS.md`.
- `stageInbound` returns `{ messageId, duplicate }` and takes an optional `{ requestId }`. The staged `conversation_id` is a placeholder, because the column is `not null`. Recorded in `docs/DECISIONS.md`.
- `lead_command_id` is written only on the identity that made the lead id; an identity that takes an existing lead through its keys does not get one. Whichever ingest finds the lead record, or the conversation record, missing creates it from the creating identity or the creating staged row. The store's command replay keeps parallel creates to one write.
- A message in a closed email thread goes to the identity's keyless open conversation on that channel, because the unique `(channel, external_thread_id)` index keeps the closed thread's key. Recorded in `docs/DECISIONS.md`.
- Added beyond the brief: a conversation or lead record that a member deleted is detached (the thread is closed; the lead is taken off its identities and keys, and its state row deleted) and the message is assigned again. Without this, every later message from that person would fail.
- Steps before the final `ctx.commit` write their own events (`inbox.message.assigned`, `inbox.message.reassigned`), and a skipped row writes `inbox.message.skipped`, because a `Change` needs at least one event. No job subscribes to these.
- `tools/checks/pins.mjs` gained one line. It is outside "Owns" but is needed to wire in the catalog entry.

## Skipped

- None. No live check belongs to this step.

## Screens

- None. This step builds no UI, so there is no `autobuild/UI_DEFERRED.md` line.
