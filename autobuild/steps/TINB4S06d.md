# TINB4S06d · When the AI cannot answer: a fixed safety notice, and staff are told

**If you review this step: do not open `autobuild/reports/TINB4S06d.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

Read `autobuild/steps/TINB4-common.md` first.

## Outcome

Given to this track by chain session A on 23 December 2026 (finding F-TINB4-S06b-1), as the source has it
(`packages/settings/src/registry/limits.ts`, `limits.notice_message`). When the reply job owes a customer an
answer and the model cannot give one, nobody is left without a word and staff always know. No model call.

**When:** the tenant's daily AI limit is used up (the website chats' share included), or the call still fails on
the job's last attempt; inside and outside office hours. Today: in office hours the writer gets nothing, staff
hear of the limit once a day for the whole tenant and of a failure by the handover; after hours nobody is told.

1. **The writer** gets one fixed notice, author `system`, at most **once an hour per conversation**:
   - The text is the catalog's (`inbox/locales/en.json`): the team will answer as soon as it can, and if anyone
     is in danger right now, call *the number*. Its wording follows the source's default message.
   - *The number:* "911" only when the country of the tenant's default legal entity
     (`tenant.legal_entities.country`, `is_default`) is `US` or `CA`; any other country, or none known: "your
     local emergency number". No new setting; no other number is ever written.
   - Language: the catalog is English only today (`inboxText`). Use what the catalog has; name it as open in the
     report; add no second text mechanism.
   - After hours with `auto_reply` and the closing message due: one message, the closing message as the business
     wrote it, then the safety sentence. The closing message still counts as sent for this closed period.
   - With `silent`: nothing but this notice, and only because the message was not answered at all.
   - Never to: an identity that opted out; a conversation a member holds or where the AI is off; a message a
     member or the AI answered meanwhile. In `draft` mode it is a draft like every text there, and staff are told.
2. **Staff** are told in every case that a customer's message stands unanswered and why (limit, or AI not
   reachable): to whom a handover goes today, at most once an hour per conversation and cause. The limit's
   once-a-day notice is replaced by this one. If `inbox.handoff` cannot say why in its text, add one notification
   kind the way `docs/HOWTO.md` says; ids only in it, no message text. An opted-out writer's message: staff are told too.
3. **The message stays unanswered** (`handled_through_seq`): the notice is no answer. A later run with a working model
   (a new message, a member's release) answers it. The notice is not the AI's first reply: a later first reply
   still carries the disclosure. A failure in office hours is still handed over, as today.

A tenant without a ready model (`stepsModelReady()` false) is not this case: nothing changes there. Say so in the report.

## Read

- `packages/server/src/inbox/ai/reply/{job,generate,commit,handoff}.ts`, `ai/model.ts`, `ai/prompt/situation.ts` (`isOwnMessage`, `closedDirective`)
- `packages/server/src/notifications/{kinds.ts,locales/en.json}`, `docs/HOWTO.md` on notification kinds
- `packages/server/test/inbox/ai/{emergency,reply,takeover,opt-out}.test.ts`; how the default legal entity is read (`packages/server/src/money`)
- `autobuild/reports/TINB4S06b.md` and `.review.md`; the source's `limits.ts` lines 55 to 75 and its use in `packages/pipeline/src`

## Owns

- The reply files above, `inbox/locales/en.json`, `notifications/kinds.ts` and its catalog (if a kind is added, with what the checks ask for)
- `packages/server/test/inbox/ai/cannot-answer.test.ts` (new); in `emergency.test.ts`, `reply.test.ts` and `takeover.test.ts` only assertions
  that say "nothing is sent" or "staff hear once a day" for exactly these two causes: each changed line is named in the report with its old and new meaning
- `docs/DECISIONS.md`, `docs/ARCHITECTURE.md` (one line)

## Do not change

- Every other test and every frozen file; the prompt (its emergency section already puts safety before anything
  else); the guard; no setting, table, migration, feature key, screen or browser test.

## Done when

- `cannot-answer.test.ts` passes, through the real reply job: both causes, each in office hours and after hours, in `normal`, `auto_reply` and
  `silent`; the notice once an hour (a second and third message, then one after an hour); **two messages at once** (two runs in
  parallel write one notice and one staff notice); US, CA, another country and none; opted out (staff only); held by a
  member; draft; the next working run answers the same message, with the disclosure; a crash between queueing and commit repeats nothing.
- First show today's behaviour: which of these cases are red before your change.
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- The source's limit settings, a notice text per business, answering emergencies past the limit with the model.

## For the reviewer (independent: you did not see the work)

**Decided by the orchestrator after the build (23 December); check them, do not undo them:**

- **Staff are told of an opted-out writer's message also when the AI works** (cause `opted_out`, at most once an hour per
  conversation). `inbox.message.received` goes only to an assignee, so without this an emergency from such a writer in an
  unassigned conversation would reach nobody. **Repair one thing:** a message that is only a stop or start word
  (`optOutWordOf`) tells nobody; it is no customer waiting for an answer. With a test for a repeated "STOP".
- **`handled: 0` with the closing message** when the model could not be asked: right, outcome 3 decides. The model never saw
  the message, so it has to be looked at again.
- **`inbox.unanswered` in place of `inbox.handoff`** for a failed model call: right, it says why. Check that it reaches at
  least the same people as before and keeps their notification preferences sensible (email, push).


By any path, can a customer hear nothing, hear it more than once an hour, or get a number of the wrong country? Can it reach an
opted-out person or cut across a member's conversation? Is every changed assertion of an older test one the brief allows?

## For the orchestrator

Tell chain session A the result. No FABLE_OWED row.
