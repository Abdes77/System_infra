# TINB4S08e · A lost turn leaves no meeting behind; retrying and editing a message need the right to send

**If you review this step: do not open `autobuild/reports/TINB4S08e.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Read

`autobuild/steps/TINB4-common.md`; `packages/server/src/inbox/ai/reply/{job,generate,commit,meeting}.ts`; `inbox/ai/tools/schedule.ts`; `inbox/leads.ts` (`retryMessage`); `inbox/ai/drafts.ts`; `inbox/outbound.ts` (`mayCreateAny`, `queueOutbound`);
their lines in `packages/server/src/procedures/inbox.ts` and `packages/api-contract/src/contract/inbox.ts`; `grep -n 'inbox.messages.retry' docs/DECISIONS.md`.

## Outcome

1. **A turn that is lost takes back what it booked.** When a turn is not written because someone was faster (a member answered or paused the AI, the customer opted out, another turn answered), a meeting that this turn booked is cancelled as after a refused
   reply: record, hold and, with a connected calendar, its event. What the turn did not book itself stays (a meeting that stood before; "already booked"). A meeting the turn CANCELLED at the customer's word stays
   cancelled (the customer asked for it), and staff are told at once that it is off, with its time: a member who answered meanwhile may have written that it stands. If the take-back itself fails, staff are told of the meeting; it is never silent. A run that is cut off between the booking and the take-back and repeated ends the same way. Look at every other way out of `runReply` after a
   booking (an error, the last attempt, the time budget, a notice that is not due): each either tells the customer or staff of the meeting, or takes it back; name each in the report.
2. **`inbox.messages.retry` asks what sending asks**: the caller's create right on the message type and the update right on the conversation, before anything is changed; without them `FORBIDDEN`, nothing queued. A message the caller may not read stays
   `NOT_FOUND`. It also asks the channel's daily limit as a send does, and a retried message counts in the day it is retried, so that repeating it
   has an end: at the limit `inbox_send_limit`, nothing queued (`atSendLimit` and the count of `queueOutbound` are one definition afterwards). This reverses the TINBS17 line of `docs/DECISIONS.md` ("needs only the read right"); the old line stays, a new one at the end reverses it.
3. **`inbox.messages.approveDraft` with a changed text asks the create right on the message type**, and every field rule of the caller that `inbox.messages.send` would apply to such a text. An unchanged draft is approved as today. A text equal to the
   draft's is no change. Refused before the first write.
4. One source of truth: the check of `queueOutbound` is used, not written again.
5. `docs/ARCHITECTURE.md` says 1 to 3 in the places that describe them; `docs/DECISIONS.md` gets its lines at the end.

## Owns

- The source files named under Read, their contract descriptions (no change of input or output), `docs/{ARCHITECTURE,DECISIONS}.md`
- `packages/server/test/inbox/ai/lost-turn.test.ts` and `packages/server/test/procedures/inbox-send-rights.test.ts` (both new, together at most 20 s)
- `packages/server/test/procedures/inbox.test.ts`, `packages/server/test/isolation/inbox.test.ts`: added cases; an assertion changes only where it says that the read right alone is enough to retry (name each)

## Do not change

- The notices, the lease and the claim (but for what 1 needs), `packages/records/src/store`, `packages/server/src/procedures/csv-import.ts`, every other test.

- Another track (TEVL2) already builds on `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext`: leave their signature and meaning alone where you can; anything needed is an optional member added at the end. Builder and
  reviewer name every change to one of the five in their report under `SHARED WITH TEVL2:` (or "none").

- Nothing that sends to a customer or asks a model starts outside a job (`runJob`): a rule on the workspace's billing stage is being put there (board order 652). For every job this step adds or changes, the report says in which billing stages it runs today.

## Done when

- Each of 1, 2 and 3 has a test that was red on the tree before the repair; the report quotes the red line of each, and says of any that was green from the start that it was.
- 1 through `runReply` with a scripted model and the real booking tools: a member answers, a member pauses, the customer opts out, another turn answers, each between booking and commit; the meeting that stood before; a meeting cancelled in the lost turn; the failed take-back; the repeated run.
- 2 and 3 through the API with roles of the tenant's own: read only; read and update without create; create without update; all rights; a channel at its limit, by sends and by retries. For a refusal: state, body, author and outbox unchanged.
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- Who may speak in a thread, and how many meetings one website visitor can book (TINB4S08f). No screen.

## For the reviewer (independent: you did not see the work)

You review permissions. As a member with less and less right: is there any way to make a message leave (send, retry, approve, edit) that asks less than sending does, or a refusal that tells of a message you may not read? As a customer and a member who
answer within the same second: does a meeting ever stand that nobody was told of, or vanish that the customer was told of? Is a meeting of another lead, of a member or from before the turn ever cancelled? Take each guard out and see its test fail.
