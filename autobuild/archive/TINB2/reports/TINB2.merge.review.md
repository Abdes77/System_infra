VERDICT: PASS

# TINB2 merge: independent security review (docs/REQUIREMENTS.md section 12)

Two rounds. The first (head e9efdb1c3) ended CHANGES NEEDED and is kept below as written. The
second, at the end of this file, reviews the repairs (774203c03..753e745ac) and ends PASS: nothing
at medium or above is open.

## First round (verdict then: CHANGES NEEDED)

Reviewer: a fresh agent that saw none of the work. Branch `claude/final-build-tinb2`, head
e9efdb1c3, base origin/main 6befe96fa. I read `git diff origin/main...HEAD` (code, migrations,
tools; not autobuild/, docs prose or lock files) and formed the findings below before reading
`autobuild/reports/TINB2.merge.md`, `TINB2S12.md` and the TINB2 lines of `docs/DECISIONS.md`.
Nothing of the product, the tests or the tools was changed. One throwaway test
(`packages/server/test/inbox/ai/zz-review-probe.test.ts`) was written, run and deleted.

Two findings at medium, both about a lead joined by a key nobody proved. The AI path the merge
repair closed is closed (I could not get anything of V into a visitor's turn, or the reverse). What
is still open is what the join does to the lead itself and to a member's reply.

## Findings

### F-1 (medium, reproduced): a proven identity is put on a lead a website visitor made or bridged

Where: `packages/server/src/inbox/leads-resolve.ts:214-226` (`leadsOfKeys` matches every row of
`inbox_identity_keys`, also the rows a widget identity stored at `:190-198`);
`packages/server/src/inbox/ingest.ts:254-256` (the `whole` gate covers email and phone only, and
only the order "V first"); `ingest.ts:1084-1100` (`channels`, `last_channel`,
`last_message_preview` and the stand-in name are written whatever the scope).

Paths, each run in the probe:
1. Pre-seed. A visitor starts a chat with `phone` = V's number, `email` = their own, `name` =
   "Vera Quill", before V ever wrote. The visitor is alone on a new lead, so `whole` is true and
   the lead record gets the visitor's email and name. V then writes from that number on a channel
   that proves it (the test channel here, WhatsApp in production): V's identity is resolved onto
   the visitor's lead. Result read back: same lead; `lead.email` = the visitor's address,
   `lead.name` = the visitor's text, `lead.phone` = V's number. This is the case DECISIONS line
   "TINB2 merge repair (security): the email or phone a website visitor typed fills an empty
   field ..." says cannot happen ("else a visitor could become the contact address of someone
   else's lead for a workflow or a template"); the repair closed only the other order.
2. Bridge. A visitor types A's email and B's phone. B's next new identity (B's first WhatsApp
   message) is resolved onto A's lead through the visitor's phone row. Result: B's conversation is
   under lead A for every member, for record rules that follow the conversation's lead, for the
   assignee's notification and for the hold. `ai/lead-scope.test.ts` asserts this as wanted
   (`expectOneLead(a, bridge, b)`); design 13 L5 says the opposite for a merge ("merges by itself
   only when the key was proven by a channel on both sides").
3. Relabel, V first. A visitor types V's email and writes: V's lead record gets
   `last_channel` = `widget`, `last_message_preview` = the visitor's words, `channels` gains
   `widget` (read back in the probe); a lead still named with the stand-in gets the visitor's
   typed name (`ingest.ts:1099-1100`, read).

The AI is not affected (scope of V's conversation: V alone, `whole` false). Members, workflows and
templates that use the lead record are.

Fix (smallest): `leadsOfKeys` ignores key rows whose identity is of a channel in
`UNPROVEN_KEY_CHANNELS`, for every identity being resolved, so nobody is ever put on a lead through
a typed key (a visitor may still join an existing lead for the members' view); and the lead
record's name, `channels`, `last_channel` and `last_message_preview` are written from a message of
such a channel only while its scope is the whole lead, as email and phone already are. Cleaner
alternative: a typed key never joins at all and is kept as a suggestion for TINB4 (design L5).
Tests that catch it: in `ai/lead-scope.test.ts`, (a) widget first with V's phone, then V on the
test channel: two leads, V's lead record holds nothing the visitor typed; (b) the bridge case with
B not on A's lead; (c) V first, then the visitor: V's lead record unchanged apart from unread.

### F-2 (medium, target reproduced; delivery read): a member's reply to the lead goes to the visitor

Where: `packages/server/src/inbox/leads.ts:407-447` (`replyConversation`), called by
`inbox.messages.send` at `packages/server/src/procedures/inbox.ts:473`.

Path: V has an email (or WhatsApp) conversation. A visitor starts a website chat with V's email and
writes "It is me, Vera, what was my gate code?". A member calls
`inbox.messages.send({ leadId: V, text })` without `conversationId` (design 13 L4 offers exactly
that). The server picks the lead's conversation with the latest inbound message: the visitor's
chat (probe: `replyConversation` answered the widget conversation, in both orders of F-1). The
widget adapter marks it sent and `GET /api/inbox/widget/messages` lists a member's sent message to
the session (`widget/service.ts:743-803`; `widget/service.test.ts` "lists only the session's
conversation, only sent replies of visible authors"). So text meant for V reaches whoever typed
V's address. The member did not choose the conversation; the server did. The merge report lists
this under "Still open 3" as accepted; it is not in `docs/DECISIONS.md`, and I do not accept it.

Fix: without `conversationId`, `replyConversation` leaves out a conversation of a channel in
`UNPROVEN_KEY_CHANNELS` unless its identity is the whole lead (`leadScope(...).whole`); when only
such conversations are left it refuses (`inbox_no_channel`), so the member must name the chat.
Test: the path above through the procedure: the message lands in V's own conversation (or is
refused) and the visitor's `listMessages` stays empty; a visitor alone on a lead is still answered.

### F-3 (low, read): a Meta channel whose access was taken away keeps its route and its messages

Where: `packages/server/src/routes/inbox-hooks.ts:116,318` (`META_RECEIVING` holds `error`),
`packages/server/src/inbox/signals.ts:382-392`, `packages/server/src/inbox/routes.ts` step 3.
Path: tenant A proved Page X and later loses it (`connection_revoked`). The channel is `error`, the
route stays A's, the hook still stores X's messages in A, and tenant B, who holds X now and proves
it with its own token, is refused `inbox_route_taken` until A removes the channel. Needs the
account to change hands between two workspaces (an agency and its client). Fix: a channel in
`error` with `connection_revoked` takes no hooks, and a create that proves the account takes the
route from a holder whose own proof now fails. Test: `inbox/channels-release.test.ts`.

### F-4 (low, read): a removed channel takes its identities out of every scope

Where: `packages/server/src/inbox/lead-scope.ts:33-37`, `handoff/locks.ts:224-230`. Path: V writes
to two mailboxes of the tenant (one lead, equal proven key); the AI hands over on mailbox 2;
an administrator removes channel 2; V writes to mailbox 1. On main the lead is held; now the
join on `inbox_channels` finds no row for the removed channel, so the handover is outside the
scope and the AI answers. Fix: left join the channels and treat a missing row by the identity's
stored kind, or count a hold of an identity whose channel is gone. Test: `ai/lead-scope.test.ts`.

### F-5 (low, read): one shared session budget when the request has no client address

Where: `packages/server/src/inbox/widget/token.ts:143-149`, `widget/service.ts:431-433`. With no
address (`clientIp` null: no forwarding header reaches the app) every visitor of a key counts as
`unknown`, so the eleventh visitor of the hour gets `429`. Availability only. Fix: say so in the
deploy notes for `TRUSTED_PROXY_HOPS` and `CLIENT_IP_HEADER`, or refuse to start without one.

## The accepted decisions

- A member's (or the provider app's) hold with an end covers the joined lead, so V too: accepted,
  low. Checked in the probe (a member's hold written from the visitor's chat pauses V's and B's
  conversations for the hold's time). An outsider needs a member to answer them first, V's
  messages still notify the assignee, and the hold ends by itself. It goes away with the cleaner
  fix of F-1.
- After a takeover "until released", a chat the lead opens later through a typed key only is not
  held: accepted. The AI answers there with that chat's own scope only, so nothing of V is told.
  Note for the record: it also applies to a conversation on a proven channel that sits on the lead
  only through a visitor's bridge (probe: A held until released, B's later conversation not held).
- A member's reply without a conversation goes to the latest message, which may be the visitor's:
  not accepted, F-2.
- "A lead joined by what a visitor typed is one lead for the members": accepted only for the
  visitor joining an existing lead; not for a proven identity joining through it, F-1.

## Checked and found sound

- The AI's scope: `lead-scope.ts`, `generate.ts:114-183`, `leads.ts` `among`; history, name,
  channels and guard keys come from the scope; the lead record only when the scope is the whole
  lead. Handover (`commit.ts:60-94`) writes its own thread only; `leadPaused` counts an AI or
  endless hold only inside the scope. Opt-out is per identity. No AI tool reads a lead. With proven
  channels only, the scope is the whole lead (but F-4). Ran `ai/lead-scope.test.ts`,
  `ai/takeover.test.ts`, `widget/service.test.ts`: 30 passed.
- Meta webhook: the app secret's HMAC over the exact bytes before any parse, lookup or write; each
  WhatsApp change, Page entry and Instagram entry mapped by its own account; channel row (kind,
  account, status) and tenant (active, features) checked; the parser's items filtered to the unit's
  account again; unknown accounts dropped with `200`; refusals uniform after the floor. Test hook
  unchanged in substance (reads before the proof are the route and the channel's box only).
- Routes: `inbox_route_find` answers nothing for a tenant that is not `active` or is `shut`; the
  widget asks it and `tenant_runtime` on every call. A Meta account is proven with the
  connection's own token on create and on a new connection (`store.ts:598-725`), the Graph host
  is fixed, the connection is read in the caller's tenant; the business account's route is proven
  again by the reconcile. A channel's account id cannot be changed, so step 3 of the reconcile
  re-claims only what was proven at create. `inbox_route_release_channel` releases only the
  caller's route while it names that channel. The mailbox proof stores only the token's hash.
- Widget: token = HMAC with the channel's own secret, domain separated, constant time, 24 hours;
  the session row (revoked, expiry, channel, origin) and the channel's route checked per call;
  rotation re-seals the secret and revokes every session in one change; a token of another
  channel or tenant starts nothing. The two exemptions in `app.ts` are exact `POST` paths, the
  handlers read no cookie and check the `Origin` against the channel's list and the session's
  origin; CORS allows the origin only on an answer given after that check, never credentials.
  Uploads: only a file the session started, at most three pending, name, type and size judged as a
  member's, size, hash and first bytes checked on completion, `scanning` before any use, attached
  to the message record by a system write and read only through that record.
- Merged code: `signals.ts` (hold first, then the thread; a repeat changes nothing), `send/job.ts`
  (main's send-time withhold kept; window per part; no token reaches the adapter), `ingest.ts`,
  `inbox-hooks.ts`, `app.ts`, `call.ts` (detail and bytes come from the cleaned answer, the workflow
  step and the connection test use `output` only). I found no check of main that was lost.
- `docs/contracts/records.md` and `packages/records/src/store/attachments.ts`: a system write
  claims only files with `uploaded_by` null, a user only their own, staff without a user none; one
  statement, same conditions otherwise.
- Migrations: tenant 3610, 3611 (tenant id first, protected, no grant by hand), 3612 (the same
  union as 3723, either order), 3613 to 3615 (additive); platform 3610 (definer functions, fixed
  search path, grants by name). `tenant-tables.ts` keeps both new tables on restore.
- The checks: `findings.mjs` only takes one more id form, ids are still compared as text and
  unique; `k1.mjs` only prints failed cases; the two adapted cases of `takeover.test.ts` assert at
  least as much as before (one adds `handled: 0`); the K1 changes of e27bf0cb2 run the jobs after
  each attack and put back the gate a fake replaced. None weakens what is proven.
- New procedures carry a feature key and the grant `customize`, answer `NOT_FOUND` for another
  tenant's channel, and have isolation inputs.

## Not checked

`pnpm verify`, K1 and K2 as a whole, any browser suite, the live Meta check; the mutation table of
TINB2S12 was not re-run. Read only in part: `whatsapp/webhook.ts`, `messenger/webhook.ts`,
`whatsapp/templates.ts`, `send/window.ts`, `email/poll.ts` and `email/normalize.ts`, the object
store's `signUpload`. Not looked at: whether anonymous website chats can use up a tenant's daily AI
limit, the 600 calls a minute limit against Meta's senders, the bucket CORS rule of
`docs/HUMAN_TODO.md` 2.11, performance.

## Second round: the repairs (commits b523feeb0 to 753e745ac)

Same rules: nothing of the product, the tests or the tools changed, nothing committed. I read
`git diff 774203c03 HEAD` first, then `autobuild/reports/TINB2.review-repairs.md` and the new
DECISIONS lines. One throwaway test (`ai/zz-review-probe2.test.ts`) was written, run and deleted.
Ran: `ai/lead-scope`, `leads-channels` (KINB13 8 of 8), `procedures/inbox`, `widget/service`,
`ai/takeover`, `isolation/inbox` (100 passed); `leads-resolve`, `ingest`, `leads-unread` (passed).

### Each repair

- **F-1: closed, in both orders and under concurrency.** `leadsOfKeys`
  (`inbox/leads-resolve.ts:238-266`) gives an identity of a proving channel only the leads a proven
  identity's key row names, and orders them by proven conversations, so a visitor neither makes
  nor chooses the lead of a proven person. The visitor first: two leads. The bridge: B has a lead
  of its own. V first: the chat is on V's lead and the ingest and the send job write nothing of
  V's record (`ingest.ts:252-262`, `send/job.ts:813-815`). Concurrency: both ingests take the
  advisory lock of the shared key before they read, so one of the two orders happens; the lead
  record is seeded from the identity that made the lead (`ensureLead`), never from who gets there
  first. Probe: the chat (V's phone, own email and name) and V's message ingested at the same
  moment, 12 times, both start orders: V's record never held anything typed, and a reply to V's
  lead never went to the chat (same lead 10 times, two leads twice).
- **F-2: closed.** `replyConversation` (`inbox/leads.ts:437-451`) leaves a website chat out unless
  its visitor is the lead's only identity, also with `channel: 'widget'`; two visitors with one
  typed address must be named. A thread of a removed channel is no candidate (inner join). Tested
  through the procedure.
- **F-4: closed, also for rows from before 3616.** The scope and `leadPaused` judge by
  `inbox_identities.channel_kind`, else the channel's row, else as proven; the test clears the
  kind and removes the channel.
- **F-5: closed as found; what is left is low (below).**
- **F-3 as F-TINB2-4, accepted at low: agreed.** The short repair would lose the messages of
  every workspace whose token only ran out, which is worse than the finding. The entry names what
  the real repair needs. Until then only the old holder or staff can free the route, so the
  RUNBOOK line the report promises (TINB2S14) is needed.
- **The website chats' half of the daily AI requests: sound.** Counted before the tenant's own
  counter, per turn, on the one path that answers a chat (`inboxModelTurn` from `decideTurn`).
  Anonymous visitors can now stop the AI only for the website chats of that day, and cost at
  most half the allowance. Known and accepted: the members get one limit notice a day for both.

### The corrected tests: honest

- The bridge assertion now proves the opposite of what it asserted, with B's whole lead record.
- KINB13 still proves one lead per person and adds the typed key in both orders (`typed_as_decided`).
  It is not weaker as a test, but it proves something else than before: email and WhatsApp share
  no proven key, so the "one lead" of the set comes from the test channel, and in production a
  person on email and WhatsApp is two leads until TINB4's suggestion. Stated in the test's head
  and in DECISIONS. For the owner to know (line of 10 December 2026), not a security matter.
- K1 attack 17: only the order of its setup changed (the proven message first); every assertion is
  as it was. I did not re-run its mutation (TINB2S12's table).

### The two migrations on a hosted database

3616: one nullable column without a default, no rewrite, no backfill, a short lock under the
migrator's `lock_timeout`; old rows read their channel's kind. 3617: one `create index
concurrently` in a no-transaction file, as 3613. Neither depends on main's 3620 and later, so the
hosted order (after them) and the fresh order (before them) give the same schema. Old code with the
new column writes null, which reads as before.

### Left, all low

- R-1 (read): a website-chat identity written before 3616 has no kind of its own; if its channel
  is removed before that visitor writes again it counts as proven, and its typed keys with it. No
  hosted database has such a row (3610 to 3617 arrive together); a development or preview database
  that ran this branch may. Fix: `removeChannel` writes the kind on the channel's identities in its
  own change, or 3616 fills it.
- R-2 (read): a session request without a client address is counted by nothing, neither here nor
  by the route limiter. On the hosted app this cannot be reached from outside: every request
  comes through Vercel's edge, which writes `x-forwarded-for` and `x-real-ip` itself. Where the
  server is run without such a proxy, sessions, staged messages and started uploads (three of 25
  MiB each per session, swept after a day) have no bound; AI cost is still bounded by the half
  share. Fix when wanted: one more counter per widget key and hour, whatever the address.
- R-3 (behaviour, decided): a visitor's message does not move a proven person's lead up in
  `inbox.leads.list`; the unread count, the timeline and the assignee's notification show it.
- Unchanged from the first round and accepted: a member's hold with an end, set in a visitor's
  chat, covers the lead the visitor joined.

### Not checked in this round

The full `pnpm verify`, K1 and K2 as a whole, browser suites, the 30 and 300 people rounds of
KINB13, the migrations against a copy of a hosted database.
