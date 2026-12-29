STATUS: DONE (repairs of `TINB2.merge.review.md`, 22 December 2026; not reviewed yet, not pushed)

# TINB2: repairs after the independent security review

F-1, F-2, F-4 and F-5 are repaired, the reviewer's open question is answered and bounded, F-3 is
recorded as finding F-TINB2-4. One DECISIONS line per decision ("TINB2 review repair ..."). Each
test was run against the source before its repair and failed there.

## F-1: a typed key decides nothing of a proven person

- `inbox/leads-resolve.ts`: an identity of a proving channel finds its lead through the keys of
  proving identities only; which of several leads is the most recently active is judged by proven
  identities' conversations only. For a visitor a proven key wins over a typed one.
- `inbox/ingest.ts`, `inbox/send/job.ts`: on a lead with a proven identity (`leadPeople`,
  `inbox/lead-scope.ts`) a website chat writes nothing of the lead record, and an answer sent in it
  neither. Members find the chat by the unread count, in the timeline and in the conversation list.
- Migrations: tenant 3616 (`inbox_identities.channel_kind`, nullable: the kind outlives the removed
  channel), 3617 (index on `(tenant_id, lead_id)`, concurrently).
- **Visitor first, then the real person: two leads.** One lead would mean moving the chat to the new
  lead: a record write outside the ingest's locked change, the unread count, the holds, and a lead
  record left behind that a member may have worked on. That is TINB4's `inbox.leads.merge`.
- Tests, `ai/lead-scope.test.ts`: pre-seed; bridge (the old assertion is corrected); the visitor's
  channel removed; the choice between two leads; V first, then the visitor, with an answer in the chat.
  Before: 5 of 7 failed (V on the visitor's lead; B on A's lead; the lead of the visitor's choice; V's
  record changed). With only `send/job.ts` put back, the last one fails.
- KINB13 (`leads-channels.test.ts`): one lead per person in every order in which each message shares a
  proven key with one before it (email, WhatsApp and the test channel, which proves both keys), the
  chat before and after. Before: `three_channels=0/8`, `typed_as_decided=4/8`.
- K1's TINB2 attack 17 built its joined lead by the chat first. The person's message now comes first;
  its assertions are unchanged.

## F-2: the server never picks a visitor's chat for a member

- `replyConversation` (`inbox/leads.ts`): no website chat without a `conversationId`, also not with
  `channel: 'widget'`, unless its visitor is alone on the lead; else `inbox_no_channel`. Slightly
  stricter than asked: a second visitor who typed the same address counts as someone else.
- It is the only place where the server picks one of a lead's conversations. Every other caller of
  `queueOutbound` (AI reply, opt-out confirmation), an approved draft and a retry name their own
  conversation; no workflow, tool or notification sends by lead.
- Tests, `procedures/inbox.test.ts`, two cases. Before: the reply landed in the visitor's chat; the
  second case answered 200 instead of 422.

## F-3: not repaired, finding F-TINB2-4 (accepted, low)

The short form (no webhooks for `connection_revoked`) would lose the messages of every workspace whose
token merely ran out. The right form needs a platform migration with two definer functions, the Page and
Instagram pair, the WhatsApp business account route, and a new proof on reactivation (today the status
alone reactivates such a channel). The finding lists it. Until then the workspace that lost the account
removes its channel, which frees the route.

## F-4: a removed channel takes nobody out of the scope

- `lead-scope.ts` judges by the identity's kind, not by the channel's row (`handoff/locks.ts` uses the
  same query). A removed website chat stays apart.
- Test, `ai/lead-scope.test.ts`. Before: the turn on mailbox 1 did not know what V wrote on the removed
  mailbox 2 (the test stops there; the hold is asserted after it).

## F-5: no session bucket shared by every visitor

- A session request without a client address is not counted, as the sign-in and open-route limiters
  already do; no client-sent address is trusted. The second, empty `TRUSTED_PROXY_HOPS` line of
  `.env.example`, which undid the first, is gone.
- Test, `widget/service.test.ts`. Before: it stopped at the first session, whose row held the shared
  bucket's hash; the eleventh refusal is the reviewer's reading, asserted after that.

## The open question: anonymous chats and the daily AI limit

Yes, they could use it up. The cost itself was bounded: 200 turns a UTC day for the whole tenant
(`limits.aiRequests`, at most 6 steps each) and 40 answers per conversation (`maxBotReplies`). But 10
new sessions an hour per address times 40 answers is 400, so one address could use all 200. Now the
website chats of a tenant share at most half (`WIDGET_AI_SHARE`, `inbox/limits.ts`; counted with
`countDailyKey`); past it a chat waits for a member. Test, `ai/lead-scope.test.ts`. Before: the second
chat reached the model.

## Commands and results

- `verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `vitest run packages/server/test/inbox packages/server/test/isolation
  packages/server/test/procedures/inbox packages/permissions packages/db`: 14,573 passed, 1 failed
  (attack 17, above). After its correction `isolation`, `inbox/meta` and `inbox/reconcile`: 2,629
  passed.
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads-channels.test.ts`: 30 of 30 and 300 of 300
  people with one lead, 1,200 of 1,200 messages, typed as decided 300 of 300, ingest p95 82.4 ms.
- `pnpm kpi:k1 --gate`: 0 leaks, 2,566 cases, 0 failed (with the corrected attack 17).
- Not run: the full `pnpm verify` (acceptance step), K2, browser suites.

## Left

1. An independent review of these repairs (CLAUDE.md): `leads-resolve.ts`, `lead-scope.ts`,
   `replyConversation`, migrations 3616 and 3617.
2. TINB4: the merge suggestion for a person who wrote after a visitor typed their key, and for email
   and WhatsApp, which prove no common key. QINB.35's example (WhatsApp joins an email lead) holds only
   where a channel proved the phone.
3. F-TINB2-4. The RUNBOOK section on a revoked token (TINB2S14) should say: remove the channel when the
   account went to someone else.
4. The website chats' limit uses the one daily-limit notice, so members get no second one if the whole
   allowance runs out later that day.
5. Unchanged and accepted by the review: a member's hold with an end, set in a visitor's chat, covers
   the lead the visitor joined.
6. `Deploy:` tenant migrations are now 3610 to **3617**.
