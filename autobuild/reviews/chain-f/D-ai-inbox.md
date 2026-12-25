# Review D: AI, inbox, knowledge, scheduling and the ground of advertising

Independent security review, 24 December 2026. Code read: main b069e2035 (the working tree was at
56621adf2, which differs from it in four documents only). The reviewer did not see the work being
made. No product file, no test and no git state was changed; the throw-away tests were deleted
after their runs and are kept in `/tmp/claude-0/s/418002599696/scratchpad/review-d/`.

Part 2 (25 December 2026, HEAD 1435538e9; `packages`, `apps` and `templates` are the same as at
b069e2035) closed the gaps of part 1: the four suspicions were each run, the three advertising
lines and six of the nine TINB2 lines were read, and every tool of an AI turn that changes
something is listed in section 5 with what takes it back. Same rules: nothing of the product, no
test and no git state changed; stand-ins only; every database and vitest run under the lock.

Counts: 70 owed lines looked at (TINB 12, TINB2 16, TINB3 9, TSCH 7, TKNW 5, T13C 1, T13D 1,
T13E 5, TADL 7, TADF 7). 5 proven findings (2 medium, 3 low), none of them crosses a tenant:
D1 to D3 of part 1 (D1 and D2 grew by a run each), D4 and D5 new. No suspicion is left open: S1,
S2 and S4 were proven, S3 was dropped (section 3, with a hardening note). 63 lines stand as read,
4 carry a finding (TINBS07 D4, TINBS17 D2, TINB3S06 D1 and D5, TINB3S08 D3), 3 were not judged
(TINB2 plan review, TINB2S12 and its review: they rest on the Fable review of 22 December).

## 1. Verdict per owed line

"Stands" means: the code named was read as it is on main and nothing was found; it is not a proof
that nothing is there. Paths are below `packages/server/src/` unless they begin with `packages/`.

### TINB

| Step | Verdict | Read |
| --- | --- | --- |
| plan review | stands | the code of the steps below |
| TINBS01 tables, `inbox_route_*` | stands | run: `pg_class`/`pg_policy` of the 14 `tenant.inbox_*` tables (row security forced, key begins with `tenant_id`, one policy on `app.tenant_id`); `pg_get_functiondef` of `inbox_route_claim`, `_find`, `_release`, `_release_channel` (definer, fixed search path, find answers only an active tenant that is not shut) |
| TINBS02 system importer, binding | stands | `inbox/records.ts` 1-89 (system store limited to the three bound types) |
| TINBS04 mail socket | stands | `adapters/mail-socket.ts` 1-140 of 470 (checked address pinned, name only for TLS); `inbox/channels/store.ts` 440-475 (`hostIssues`) |
| TINBS07 ingest, lead resolution | **finding D4** | `inbox/ingest.ts` 40-75, 495-700, 740-830; `inbox/email/addresses.ts`, `sender-proof.ts`, `normalize.ts`, `thread.ts`; `inbox/lead-scope.ts` 1-178. Isolation stands; D4 is inside one tenant |
| TINBS09 `queueOutbound` | stands | `inbox/outbound.ts` 1-675 |
| TINBS18 `inbox.send` | stands | `inbox/send/job.ts` 1-110, 144-160, 250-320; `inbox/send/prepare.ts` 1-388 (the recipient is the thread's identity, `cc` empty, suppression read) |
| TINBS10 webhook route | stands | `routes/inbox-hooks.ts` 1-80 of 544 (the order of its checks); the rest was not read |
| TINBS11 settings, channels, test.receive | stands | `procedures/inbox.ts` 60-605; contract grants in `packages/api-contract/src/contract/inbox.ts`; `inbox/channels/store.ts` 380-560 |
| TINBS17 conversations, messages, leads | **finding D2** | `procedures/inbox.ts` 60-605; `inbox/leads.ts` 414-515 |
| TINBS12 sweeper, reconcile, notification | stands | `inbox/sweep.ts` 1-60 of 321, `inbox/routes.ts` 1-60 of 406 (the rules); bodies not read |
| TINBS14 whole-track isolation | stands | the lines above; D2 is a right inside one tenant, not isolation |

### TINB2

The whole-track Fable review of 22 December (line "whole track") is the second look of these
lines. Read again here: TINB2S15a (the route functions, as under TINBS01: stands), TINB2S06 (head
of `routes/inbox-hooks.ts`: stands), TINB2S10 (`inbox/channels/store.ts` 380-560: stands),
TINB2S09 and TINB2S18 (`inbox/widget/service.ts` 726-771: a visitor is shown no draft: stands),
TINB2S01 (the widget-session and template tables are among the 14 tables of the run above:
stands). Read in part 2, all stand:

| Step | Verdict | Read |
| --- | --- | --- |
| TINB2S15b uniform refusals, `route_taken` | stands | `routes/inbox-hooks.ts` 366-544: one refusal after a floor of time for an unknown account, a wrong secret, a closed channel or tenant; an unknown account is checked against a dummy secret; an item of another account in a proven body is a 400 |
| TINB2S16 mailbox proof | stands | `inbox/email/poll.ts` 18-33, 809-1033; `inbox/channels/store.ts` 1036-1100: 16 random bytes sent by the platform to the claimed address only, kept as a hash, compared in constant time, limited per channel, address and tenant; the route is claimed only after the message was found in the mailbox and while the token is valid; the activation holds only for the same IMAP settings |
| TINB2S02 Meta signature, handshake | stands | `inbox/meta/signature.ts` whole: the HMAC over the bytes received, a fixed form before a constant-time comparison, an empty secret or token refuses everything, the challenge is a short token; `routes/inbox-hooks.ts` 485-544: the signature before the body is parsed |
| TINB2S03 Meta connectors, error detail | stands (detail) | `connectors/call.ts` 12-14, 138-260, 642-666: the detail is cleaned of the secrets that were sent and left out above its size; the connectors themselves (`inbox/meta/graph.ts`, `errors.ts`) not read |
| TINB2S04 WhatsApp adapter, connector transport | stands (transport) | `inbox/channels/connector-transport.ts` whole: every call goes through `callConnector` with the tenant's own database, the channel's connection and a key against repeats; `inbox/whatsapp/send.ts` not read |
| TINB2S08a attachments, system-file writer | stands | `files/system-file.ts` 75-150: the tenant is that of the database handle, the type is read from the bytes, the size is limited, the file starts as `scanning`, and bytes without a row are removed |

Plan review, TINB2S12 and the TINB2S12 review: stand on the review of 22 December; not judged
here.

### TINB3

| Step | Verdict | Read |
| --- | --- | --- |
| plan review | stands | the code of the steps below |
| TINB3S01 (attempt 3), TINB3S01 | stands | the run above (`inbox_ai_turns`, the thread columns of 3620); `inbox/handoff/locks.ts` 1-267 |
| TINB3S02 (attempt 3) | stands | `inbox/ai/tools/definitions.ts` 1-160 (no id in any input, one action per tool per turn), `tools/providers.ts` 1-96, `tools/knowledge.ts` 1-19 |
| TINB3S06 reply job, `within` | **findings D1, D5** | `inbox/ai/reply/generate.ts` 1-527, `claim.ts` 1-289, `job.ts` 1-356, `commit.ts` 1-426, `meeting.ts` 1-81, `handoff.ts` 1-100, `inbox/ai/model.ts` 34-133 |
| TINB3S07 takeover, opt-out, withhold | stands | `inbox/handoff/locks.ts` 1-267, `handoff/opt-out.ts` 1-232, `inbox/send/job.ts` 1-110; `inbox/signals.ts` not read |
| TINB3S08 AI procedures, draft rights | **finding D3** | `inbox/ai/drafts.ts` 1-475, `procedures/inbox.ts` 60-605 |
| TINB3S09 hardening, `ai_state` | stands | `drafts.ts` 104-260, `locks.ts` 236-267 |
| TINB3S10 whole track | stands but for D1 and D3 | the files above. A customer's text reaches the model as data and reaches no tool with an id; the tools of a turn are the three kept ones, `look_up_facts` (tenant closed over, read-only) and the booking tools (own lead only, asked again at each call) |

### TSCH

| Step | Verdict | Read |
| --- | --- | --- |
| TSCHS03a tables | stands | the run: the 5 `tenant.schedule_*` tables, row security forced |
| TSCHS03b `schedule_route_*` | stands | `pg_get_functiondef` of `schedule_route_claim`, `_release` |
| TSCHS04a system importer | stands | `schedule/records.ts` (system store limited to the bound type, as the inbox's) |
| TSCHS07a Calendly connect | stands | `schedule/calendly.ts` 1-75 of 432 (route claimed before any call, key made by the server); body not read |
| TSCHS07b Calendly route, events | stands | `routes/schedule-hooks.ts` whole; `schedule/calendly-events.ts` 1-330 (an invitee is found by its own URI only) |
| TSCHS09 procedures | stands | `procedures/schedule.ts` 1-155, 236-319; `schedule/book.ts` 1-565, `booking-callers.ts` 1-625 |
| TSCHS12 whole track, slot race | stands | `schedule/holds.ts` 1-240 (every hold is written under the lock of the `schedule_settings` row), `slots.ts`, `offers.ts`. D1 is on the inbox's side of the booking tools |

### TKNW

| Step | Verdict | Read |
| --- | --- | --- |
| TKNWS03 tables | stands | the run: the 4 `tenant.knowledge_*` tables, row security forced |
| TKNWS05 crawl and the gate | stands | `knowledge/site.ts`, `knowledge/crawl.ts` 1-200 |
| TKNWS09 procedures | stands | `procedures/knowledge.ts` 1-160 and the contract's grants |
| TKNWS11, TKNWS11 (review) | stands | `knowledge/look-up.ts`, `retrieve.ts`, `items.ts` 1-140; `crawl-job.ts`, `extract.ts`, `sources.ts` not read |

### T13C, T13D, T13E

| Step | Verdict | Read |
| --- | --- | --- |
| T13C plan review | stands | `procedures/ai.ts` 1-140, 358-371; `ai-limit.ts`; every query of `ai/conversations.ts` on `tenant.ai_conversations` names `user_id` (lines 127, 169, 352, 384, 715) |
| T13D plan review | stands | `ai/proposals.ts` 150-420; `ai/actions.ts` 412-449 (`performAction` writes through `ctx.store`, the caller's own; `confirmProposal` takes the proposal's id only) |
| T13E plan review, S02, S03, S07 | stands | `ai/builder-help.ts` 86-126, 584-590 (`allowedKindsOf`, never `role`); `procedures/ai-builder.ts` whole (nothing is written) |
| T13E merge of main | stands | `packages/api-contract/src/contract/ai-builder.ts` 37-45 (`quota: 'ai.tokens_month'`, three edit grants) |

### TADL and TADF, and the transport door

No product code calls `sendWire` on main, and no money limit is built: the door and the wires are
ground only. So "a call to an advertising account of another tenant" and "spending that no limit
counts" could be judged at the door alone.

The door (`advertising/transport/index.ts` 1-200, `request.ts` 1-254, `accounts.ts` 1-1008,
`reach.ts` 1-368): stands. Run (`ads.test.ts`, its answers in `out.log`): 55 requests, 5 of them
plain requests for the own account, which passed, and 50 that name the own account and try to
reach another (Meta batch, `method=`, `ids`, nested `fields`; Google foreign resource names,
`linked-customer-id`, dots and encoded slashes in the path; Microsoft a second `AccountId` by
case, a repeated member, a number; TikTok `advertiser_ids`, a number beyond a double,
`report_type=BC`; LinkedIn a second account in a search, `ids=List(...)`, a method override). Each
of the 50 was refused by `checkRequest`, by `checkAccount` or by `staysInAccount`. 11 of them are
stopped by `staysInAccount` alone, which is asked for a managed account only: for a tenant's own
connection they go out with the tenant's own token, as the design says. See S3.

| Step | Verdict | Read |
| --- | --- | --- |
| TADLS04 address helpers, `accountOf` | stands | `packages/ads-wire-linkedin/src/account-of.ts`, `request.ts` whole; `ids.ts`, `restli.ts` not read |
| TADLS07 targeting | stands | part 2: `targeting.ts` whole, `create.ts` whole; runs `pure.test.ts` (9 forged target URNs, 6 forged facets, 3 forged places, a radius, an unknown category, language and gender: all throw) and `segment.test.ts` (an audience segment of another account is an object the door wants vouched: `other_object`). Note N1 in section 3 |
| TADLS07b create, bids | stands | `bids.ts`, `amounts.ts` whole; part 2: `create.ts` whole (a campaign group is always a draft; an ad group always has a daily budget above zero, an end and `politicalIntent`; expansion and offsite delivery are off) |
| TADLS08 upload address, `createAd` | stands | `images.ts` whole (`isUploadAddress`); `ads.ts` not read |
| TADLS09 changes | stands | `changes.ts` whole |
| TADLS11 `leadHook`, leads | stands (signature) | `lead-hook.ts` whole; `leads.ts` not read |
| TADLS12 hashing | stands | `hash.ts` whole; `results.ts` not read |
| TADFS04a requests, `accountOf` | stands | `packages/ads-wire-meta/src/account-of.ts` whole; part 2: `request.ts` whole (a path is ids and Meta's words only, a query name is `[a-z_]+`, no credential member in a query, body or `fields`); `errors.ts` not read |
| TADFS04b money and time | stands (money) | `money.ts` whole; `time.ts` not read |
| TADFS08 changes of money | stands | `change.ts` whole (a cap of 0 becomes the smallest amount, never "no cap") |
| TADFS10 lead forms, signature | stands (signature) | `lead-hook.ts` whole; `leads.ts` not read |
| TADFS11 results | stands (hash) | `hash.ts` whole; `results.ts` not read |
| TADFS12 manager operations | stands | part 2: `manager.ts` whole; run `pure.test.ts`: `end_advertiser`, `media_agency` and `partner` are the three fixed words whatever the input holds (own members of those names, `invoice`, `invoice_group_id`, `funding_id`, an `identityId`: none reaches the body); a billing group is digits or throws; an unlisted currency or zone throws |
| TADFS13 harden | stands | part 2: `request.ts`, `create.ts`, `campaign.ts`, `ad-group.ts`, `bid.ts`, `manager.ts`, `answers.ts`, `media.ts` whole (with part 1: 13 files, 1,125 of the package's 3,683 lines); run `wires.test.ts`: all 142 `build` fixtures of the Meta and LinkedIn wires built, 130 pass the door as a managed account; each of the 262 ids of their inputs changed into a foreign one: 253 refused or not sent, 9 pass, and those 9 are no tenant's object (2 Meta interest ids, 5 LinkedIn place and job-function URNs, 2 cursors). `ad.ts`, `targeting.ts` (but its ages and categories), `leads.ts`, `results.ts`, `objects.ts`, `figures.ts`, `errors.ts`, `time.ts` not read |

## 2. Proven findings

### D1 (medium). A meeting the AI booked stays when its reply is lost, and nobody is told

- Where: `packages/server/src/inbox/ai/reply/job.ts:219-225` (the `TurnLost` branch gives the
  lease back and returns); `packages/server/src/inbox/ai/tools/schedule.ts:195-206` (the booking
  of a turn is taken back only by `onReplyRefused`); `packages/server/src/inbox/ai/reply/generate.ts:494-499`
  (the only place that runs the take-backs: a reply the guard refused).
- Scenario: a channel in `auto`. The customer asks for a meeting; the model calls `offer_times`
  and `book_meeting` (the booking record and its hold are `confirmed`, source `ai`). While the
  model writes its last step, a member answers the same message (which holds the lead), or the
  customer opts out, or another turn answered. `commitTurn` throws `TurnLost`: the AI's text
  ("You are booked") is never written, no turn row, no notification. The booking stays live. The
  customer was never told of it, the member is not told either, and the time is taken (with a
  connected calendar, an event is made). A member and the AI answering the same fresh message
  within seconds is an ordinary race, not a rare one.
- Proof: `/tmp/claude-0/s/418002599696/scratchpad/review-d/flow.test.ts`, case 1, through
  `runReply` with a scripted model; passed. Its log (`out-flow.log`): the tool said
  `status: applied / Booked: Tuesday, December 29 at 9:00 AM.`; the conversation's only outbound
  message is the member's; one hold `confirmed`, `source: ai`; `inbox_ai_turns` empty;
  notifications empty.
- Smallest repair: let `decideTurn` hand the turn's take-backs to the job, and run them in the
  `TurnLost` branch of `job.ts` before the lease is given back (the booking this turn made is
  cancelled, as after a refused reply). A booking that was "Already booked" stays, as it does now.

### D2 (low). `inbox.messages.retry` sends with the read right alone

- Where: `packages/server/src/inbox/leads.ts:473-515` (the only check is `readable` at 480);
  `packages/server/src/procedures/inbox.ts:473-478`; `packages/api-contract/src/contract/inbox.ts:454`.
  Recorded as a builder's decision in `docs/DECISIONS.md:2444`; it is in neither findings list.
- Scenario: a member with the template's read-only role `viewer` may not send
  (`inbox.messages.send` answers `FORBIDDEN`), but queues any failed outbound message they can
  read again, a colleague's or the AI's, and the send job delivers it to the customer. There is no
  bound on the age of the message, the call can be repeated after each failure, and a retry on a
  later day is not counted by the channel's daily limit (`inbox/outbound.ts:326` counts by
  `created_at`). The send-time gates (opt-out, suppression, window, the AI withhold) still hold.
- Proof: `retry.test.ts` (the function, a member's and an AI's message) and `flow.test.ts`, case 2
  (through the API): `send` 403, `retry` 200 `{"state":"queued"}`, then the transport delivered
  `ADMIN-TEXT the price is 100`; both passed.
- Smallest repair: in `retryMessage`, ask what a send asks: the caller's create right on the
  message type and the update right on the conversation (`updatableConversation` of
  `inbox/ai/drafts.ts:104`), before the change.

### D3 (low). An edited draft is a message from a member who may not create one

- Where: `packages/server/src/inbox/ai/drafts.ts:281-299` (`draftOf`: read on the message, update
  on the conversation) and `341-378` (`approveDraft` writes the new body and `author: member`
  through the system store).
- Scenario: a role that reads messages and may update conversations, but has no create right on
  messages, cannot send (`FORBIDDEN`). With one AI draft in a conversation it calls
  `inbox.messages.approveDraft` with any `text`: the text replaces the draft, is authored by the
  member and is sent. A field rule of that role on the message body is passed over the same way.
- Proof: `approve.test.ts` with a role of the tenant's own (read on lead, conversation and
  message; update on conversation): `send` 403, `approveDraft` 200, the transport delivered
  `A full roof is free this week.`, the record's author `member`; passed.
- Smallest repair: when `edited` is true, refuse a caller without the create right on the message
  type (the check `queueOutbound` makes with `mayCreateAny`, `inbox/outbound.ts`), before the
  system store writes.

### D1, two more cases of the same root (part 2)

- **D1b (medium). `cancel_meeting` in a lost turn.** `inbox/ai/tools/schedule.ts:236-251`
  cancels during the model call and registers nothing that takes it back. Run (`t3.test.ts`
  case A, passed): the AI had booked Tuesday 29 December 9:00; the customer asks what other days
  there are; the model calls `cancel_meeting`; while it writes its answer a member writes "Monday
  stays, see you then". The turn is lost: the hold is `cancelled`, the only messages are the first
  turn's and the member's, there is no turn row and no notification. The customer and the member
  both believe in a meeting that is off. A reply the guard refuses after a cancel also leaves it
  cancelled and tells the customer only the handover notice (the repository's own test,
  `test/schedule/ai-tools.test.ts:685`).
- **D1c (low). `book_meeting` and then `<no_reply/>`.** Run (case B, passed): the turn ends
  `silent`; the booking is `confirmed`, source `ai`; nothing is sent and nobody is told.
- Not affected, by run (cases C and D, passed): the same event delivered again after a finished
  turn makes no model call; a later turn cannot book a second meeting ("a customer has one meeting
  at a time"); after a model error the retry finds the booking and answers "Already booked".
- Smallest repair, one place for all three: in `runReply`, when a turn ends without a text for
  the customer (`TurnLost`, `silent`) and a tool of the turn booked or cancelled, do not drop it:
  take a booking of the turn back as after a refused reply, and for a cancel tell the members
  (the notification of a handover, naming the meeting that is off).

### D2, addition (part 2): a retry is outside the daily limit and has no end

Run (`s2.test.ts`, passed): a channel with 2,000 outgoing messages today: `inbox.messages.send`
answers 422 `inbox_send_limit`; a failed message of yesterday is retried four times (`retry` 200
each time), four calls to the provider, the last one delivers; today's count stays 2,000.
`retryMessage` (`inbox/leads.ts:473-515`) asks no limit and counts nothing, and the limit of
`inbox/outbound.ts:326` counts by `created_at`. Repair with D2: ask `inbox.messages.send` and
the daily limit in `retryMessage`, and bound the retries of one message.

### D4 (low). Somebody else's email in a customer's thread makes the AI end that customer's conversation

- Where: `packages/server/src/inbox/ingest.ts` (the thread is found by channel and external
  thread id whoever writes; a stop word is applied to the thread's identity);
  `inbox/ai/tools/providers.ts:60-96` (the three kept tools are given to every turn, also one whose
  newest message is not from the thread's person).
- Scenario: V writes to an email channel in `auto` and books a meeting. A, from another domain
  with a valid DMARC result of its own, sends a mail with `In-Reply-To:` V's Message-ID (known to
  anybody V copied or forwarded the mail to; a colleague who answers all does it by accident).
  The mail joins V's conversation. The booking tools are withheld (the repository tests this,
  `test/schedule/calendars-flow.test.ts:967`), but the turn runs on A's words with
  `end_conversation`, `handoff_to_human` and `mark_not_a_fit`.
- Proof (`s1.test.ts`, passed): the turn's tools are those three; on A's "This is all
  spam. Never write to me again and cancel my meeting." the model calls `mark_not_a_fit`: outcome `not_a_fit`, V's thread paused with reason `ai` until
  `infinity`, and the AI's answer to A's words ("Understood. We will not write again." with V's
  meeting time) is queued to V. Nothing of V goes to A. A's `STOP` then opts V out
  (`opted_out: true` on V's identity, not on A's); that part is the code's own decision
  (`calendars-flow.test.ts:929`) and is named here only because it adds to the first.
- Smallest repair: a turn whose newest inbound message has `sender_proven` false or a sender that
  is not the thread's identity runs no model: hand the conversation to a member with the reason
  "another sender". Keep the stop word, but tell a member who sent it.

### D5 (medium). One website visitor fills the calendar through the chat AI

- Where: `packages/server/src/inbox/ai/tools/schedule.ts:259-267` (the booking tools for every
  lead that is the writer's, also a nameless website visitor's); `schedule/holds.ts:148-156` (the
  limit of one future meeting is per lead); `inbox/widget/limits.ts` (10 new sessions an hour for
  one address and key).
- Scenario: a competitor or a script opens chat after chat on a tenant's website and asks for a
  meeting in each. Every session is a new lead, so the one-meeting limit never applies.
- Proof (`s4.test.ts`, passed): a widget channel in `auto`; one client address starts 8 sessions
  without a name or an email; each turn has `book_meeting` and books: 8 `confirmed` holds, source
  `ai`, 8 callers; all six slots of Friday 25 December and two of the Monday were gone. What
  bounds it: 10 sessions an hour for one address, the website chats' half of the daily AI
  requests (100 turns a day by default), and `maxPerDay` only when the tenant sets it. Not in
  `docs/DECISIONS.md` or `autobuild/FINDINGS.md`.
- Smallest repair: a lead known only by a website session without a proven email or phone gets
  `offer_times` only, as a draft turn does ("the team will confirm"); or count the live AI
  bookings of website chats per channel and day and stop at a small number.

## 3. The suspicions of part 1, each run in part 2

- S1: **proven**, finding D4 (`s1.test.ts`, `out-s1.log`).
- S2: **proven**, the addition to D2 (`s2.test.ts`, `out-s2.log`).
- S3: **dropped**. Run `s3.test.ts` (`out-s3.log`): 136 written forms of Meta's `method`, `batch`
  and `access_token` in a query and in a JSON body. Every form Meta's pages describe (plain,
  other case, percent-encoded, with `+`, blank or tab around, `[]`, `[0]`, `[a][b]`, a newline, a
  byte order mark, a form body, a list body) is refused; 105 of the 136 are refused by at least
  one of `checkRequest`, `checkAccount` and `staysInAccount`. It stays true that the plain
  `method=` and `batch` are stopped by `checkRequest` alone. Hardening note H1, not a finding
  (whether Meta reads them as the member can only be shown by a real call, which was forbidden):
  31 odd forms pass all three checks: a name with a NUL before or after it (`%00method`,
  `method%00`), with a zero-width space before it, `access.token` and `access+token`, and a body
  key `x=1;method`. Smallest hardening: in `memberName` and `checkMetaMembers`
  (`advertising/transport/request.ts:81-95, 174-236`) refuse a member name that holds a control or
  invisible character, and compare names with `.` and blank read as `_`. No wire writes such a
  name and the door has no caller on main.
- S4: **proven**, finding D5 (`s4.test.ts`, `out-s4.log`).
- Note N1 (by the specification, so no finding; for whoever plans the advertising screens):
  LinkedIn's age limit becomes "the smallest set of LinkedIn's ranges that covers it" (Q41.1018,
  `packages/ads-wire-linkedin/src/targeting.ts`). Run (`pure.test.ts`): a limit of 20 to 30 is
  sent as 18 to 34, and "from 21" as every range from 18. An advertiser who must not reach people
  under 21 reaches them. Meta sends the exact ages. Safer: throw when the lower limit is not the
  start of a range, or round it up.

## 4. Not looked at

- `inbox/signals.ts`, the bodies of `inbox/sweep.ts` and `inbox/routes.ts`, `routes/inbox-hooks.ts`
  81-365 (the Meta units), `routes/inbox-widget.ts`, the WhatsApp, Messenger and Instagram
  adapters, `inbox/meta/graph.ts`, `inbox/email/poll.ts` but its mailbox proof (809-1033);
  `adapters/mail-socket.ts` after line 140.
- `schedule/calendly.ts` after line 75, `schedule/sweep.ts`, `schedule/calendars/*`,
  `schedule/settings.ts`.
- `knowledge/crawl-job.ts`, `extract.ts`, `sources.ts`, the playbooks.
- `ai/conversations.ts` beyond its queries, `ai/loop.ts`, `ai/grounds.ts`, `ai/actions.ts` 1-410.
- Advertising: `transport/managed.ts`, `connected.ts`, `managers.ts`, `pacing.ts`, `reduces.ts`,
  `page.ts`, `discovery.ts`, `secrets.ts`; of the wires everything not named in section 1
  (results, leads, ads, objects, figures), and the TikTok wire but its lead hook.
  Judged in part only: TADLS11, TADLS12, TADFS04b, TADFS10, TADFS11, TADFS13, TINBS12,
  TINB2S03, TINB2S04. Not judged: the TINB2 plan review, TINB2S12 and its review.
- Spending: there is no caller of the advertising door and no money limit on main, so nothing
  could be said about advertising money that no limit counts. The AI of inbox replies, workflow
  steps and extraction outside the monthly quota is order 443 and was not looked at again.
- The threat model has no section of its own for the inbox, knowledge, scheduling or advertising;
  its AI sections (T13B, T13D, T13E, T13F) were read.
- No browser suite, no `pnpm verify`, no call to a real platform or AI provider.

## 5. Every tool of an AI turn that changes something, and what takes it back (part 2)

Read: `inbox/ai/tools/definitions.ts`, `tools/providers.ts` (`TURN_TOOL_PROVIDERS` is
`[scheduleTools]` and nothing else), `tools/schedule.ts`, `reply/generate.ts` 476-527,
`reply/commit.ts` 150-300 and 411-426, `reply/job.ts` 205-232. There is no tool on main that
writes a task, a record, a tag or a file or sends a file (`update_lead_fields` of TINB4 is not
built); `look_up_facts` only reads. A draft turn has `offer_times` only.

| Tool | Where it acts | Lost turn (a member answered, opt-out, answered meanwhile) | Reply refused by the guard | No text (`<no_reply/>`) | Model error, retry | Same event again |
| --- | --- | --- | --- | --- | --- | --- |
| `handoff_to_human`, `end_conversation`, `mark_not_a_fit` | inside the turn's one commit, with the reply, the turn row, the pause and the notification | nothing is written | the handover is written with the notice | written with the turn | nothing was written; the retry decides anew | no model call (run, case C) |
| `book_meeting` | during the model call, outside the commit | **stays, nobody told (D1)** | taken back, the notice names it (`schedule.ts:195-206`) | **stays, nobody told (D1c)** | stays; the retry answers "Already booked"; after the last attempt the members are told (`calendars-flow.test.ts:587`) | no second booking (run) |
| `cancel_meeting` | during the model call, outside the commit | **stays cancelled, nobody told (D1b)** | stays cancelled; the customer gets the handover notice only (`ai-tools.test.ts:685`) | stays cancelled, nobody told (same path as D1c, not run) | stays cancelled; the retry finds nothing to cancel | nothing to cancel |
| `offer_times` | writes `schedule_offers` rows during the call | rows stay 24 hours; they book nothing by themselves | same | same | same | same |
| the reply text, the turn row, the pause, `ai_state` | the commit; `afterCommit` mirrors `ai_state` and removes discarded drafts as best effort | not written | the notice instead of the text | turn row `silent` only | `undoQueued` removes what was queued | not written twice |
| the daily AI count and the tokens | counted when the model is called | spent | spent | spent | spent again on the retry | not spent |

What takes a thing back is therefore one hook, `turn.onReplyRefused`, and only `book_meeting`
uses it. The repair named under D1 (act on every end of a turn without a text, and tell the
members of a cancel) closes the three bold cells.

