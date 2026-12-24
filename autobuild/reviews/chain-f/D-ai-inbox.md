# Review D: AI, inbox, knowledge, scheduling and the ground of advertising

Independent security review, 24 December 2026. Code read: main b069e2035 (the working tree was at
56621adf2, which differs from it in four documents only). The reviewer did not see the work being
made. No product file, no test and no git state was changed; the throw-away tests were deleted
after their runs and are kept in `/tmp/claude-0/s/418002599696/scratchpad/review-d/`.

Counts: 70 owed lines looked at (TINB 12, TINB2 16, TINB3 9, TSCH 7, TKNW 5, T13C 1, T13D 1,
T13E 5, TADL 7, TADF 7). 3 proven findings (1 medium, 2 low), none of them crosses a tenant.
4 suspicions not proven. 55 lines stand as read, 3 carry a finding, 12 were not judged here: 3
advertising lines for want of reading (section 4) and 9 TINB2 lines that rest on the Fable review
of 22 December and were not read again.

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
| TINBS07 ingest, lead resolution | stands | `inbox/ingest.ts` 40-75, 495-700, 740-830; `inbox/email/addresses.ts`, `sender-proof.ts`, `normalize.ts`, `thread.ts`; `inbox/lead-scope.ts` 1-178. See suspicion S1 |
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
stands). Plan review, TINB2S15b, S16, S02, S03, S04, S08a, S12, S12 review: stand on the review
of 22 December; not read again.

### TINB3

| Step | Verdict | Read |
| --- | --- | --- |
| plan review | stands | the code of the steps below |
| TINB3S01 (attempt 3), TINB3S01 | stands | the run above (`inbox_ai_turns`, the thread columns of 3620); `inbox/handoff/locks.ts` 1-267 |
| TINB3S02 (attempt 3) | stands | `inbox/ai/tools/definitions.ts` 1-160 (no id in any input, one action per tool per turn), `tools/providers.ts` 1-96, `tools/knowledge.ts` 1-19 |
| TINB3S06 reply job, `within` | **finding D1** | `inbox/ai/reply/generate.ts` 1-527, `claim.ts` 1-289, `job.ts` 1-356, `commit.ts` 1-426, `meeting.ts` 1-81, `handoff.ts` 1-100, `inbox/ai/model.ts` 34-133 |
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
| TADLS07 targeting | not judged | `targeting.ts` not read |
| TADLS07b create, bids | stands (bids) | `bids.ts`, `amounts.ts` whole; `create.ts` not read |
| TADLS08 upload address, `createAd` | stands | `images.ts` whole (`isUploadAddress`); `ads.ts` not read |
| TADLS09 changes | stands | `changes.ts` whole |
| TADLS11 `leadHook`, leads | stands (signature) | `lead-hook.ts` whole; `leads.ts` not read |
| TADLS12 hashing | stands | `hash.ts` whole; `results.ts` not read |
| TADFS04a requests, `accountOf` | stands | `packages/ads-wire-meta/src/account-of.ts` whole; `request.ts`, `errors.ts` not read |
| TADFS04b money and time | stands (money) | `money.ts` whole; `time.ts` not read |
| TADFS08 changes of money | stands | `change.ts` whole (a cap of 0 becomes the smallest amount, never "no cap") |
| TADFS10 lead forms, signature | stands (signature) | `lead-hook.ts` whole; `leads.ts` not read |
| TADFS11 results | stands (hash) | `hash.ts` whole; `results.ts` not read |
| TADFS12 manager operations | not judged | `manager.ts` not read |
| TADFS13 harden | not judged | the package as a whole was not read |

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

## 3. Suspicions, not proven

- S1 (read, not run). `inbox/ingest.ts` finds an email thread by `(channel, external thread id)`
  whoever writes. Someone who knows a Message-ID of a thread can write into it: `sender_proven`
  is lowered and the booking and knowledge tools are withheld, but the three kept tools stay, and
  the reply goes to the thread's own person. So a third party may be able to make the AI hand
  over, stop replying or mark the lead "not a fit", and a `stop` word opts the thread's person out
  (the last is accepted in the code's own comments).
- S2 (read, part of D2). A retried message is outside the daily limit of its channel and can be
  retried without end.
- S3 (seen in the run of the door, no request got through). Meta's `method=` and `batch` forms
  pass `checkAccount` and `staysInAccount` and are refused by `checkRequest` alone
  ("method override"): one layer, where the other forms have two.
- S4 (read, not run). Each new widget visitor is a new lead with one future booking, so many
  widget sessions can take many times through the AI; bounded by the widget's share of the daily
  AI limit and the schedule's day limit.

## 4. Not looked at

- `inbox/signals.ts`, the bodies of `inbox/sweep.ts`, `inbox/routes.ts` and `routes/inbox-hooks.ts`
  after their heads, `routes/inbox-widget.ts`, the WhatsApp, Messenger and Instagram adapters,
  `inbox/email/poll.ts`, the attachment writer; `adapters/mail-socket.ts` after line 140.
- `schedule/calendly.ts` after line 75, `schedule/sweep.ts`, `schedule/calendars/*`,
  `schedule/settings.ts`.
- `knowledge/crawl-job.ts`, `extract.ts`, `sources.ts`, the playbooks.
- `ai/conversations.ts` beyond its queries, `ai/loop.ts`, `ai/grounds.ts`, `ai/actions.ts` 1-410.
- Advertising: `transport/managed.ts`, `connected.ts`, `managers.ts`, `pacing.ts`, `reduces.ts`,
  `page.ts`, `discovery.ts`, `secrets.ts`; of the wires everything not named in section 1
  (targeting, creation, results, leads, manager operations), and the TikTok wire but its lead hook.
  Not judged for want of reading: TADLS07, TADFS12, TADFS13; judged in part only: TADLS07b,
  TADLS11, TADLS12, TADFS04a, TADFS04b, TADFS10, TADFS11, TINBS10, TINBS12.
- Spending: there is no caller of the advertising door and no money limit on main, so nothing
  could be said about advertising money that no limit counts. The AI of inbox replies, workflow
  steps and extraction outside the monthly quota is order 443 and was not looked at again.
- The threat model has no section of its own for the inbox, knowledge, scheduling or advertising;
  its AI sections (T13B, T13D, T13E, T13F) were read.
- No browser suite, no `pnpm verify`, no call to a real platform or AI provider.
