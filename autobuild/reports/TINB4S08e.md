STATUS: DONE

TINB4S08e: a lost turn takes back what it booked; sending again and approving another text ask the rights of a send.

## Held on this tree before the repair

The new tests ran against a copy of `HEAD` with only the tests and migration 3636 laid over it: `Tests 33 failed | 28 passed (61)` (three files). Two cases of `lost-turn.test.ts` that repeated others were taken out after that run, one of them red and one green in it.

| Point | Held | Test | Red line before | Repaired in |
| --- | --- | --- | --- | --- |
| D1 | yes | `packages/server/test/inbox/ai/lost-turn.test.ts`, "a member answers: the meeting the turn booked is taken back" | `AssertionError: expected [ { …(9) } ] to deeply equal []` | `packages/server/src/inbox/ai/reply/{job,meeting,commit,generate,handoff}.ts`, `ai/tools/schedule.ts` |
| D2 | yes | `packages/server/test/procedures/inbox-send-rights.test.ts`, "reader: no retry and no other text for a draft, …" | `AssertionError: expected [ 200 ] to deeply equal [ 403 ]` | `packages/server/src/inbox/{leads,outbound}.ts` |
| D3 | yes | the same file; first run, "noCreate: another text is FORBIDDEN before anything is written" | `AssertionError: expected [ 200 ] to deeply equal [ 403 ]` | `packages/server/src/inbox/ai/drafts.ts`, `leads.ts`, `outbound.ts` |

D2, the daily limit: "reached by sends", "reached by retries", "a message of today that is sent again counts twice", each `expected [ 200 ] to deeply equal [ 422, 'inbox_send_limit' ]`.
D3 was seen in the first form of the file, where retry and approval were cases of their own. They are one case per role now, so on the old tree that case stops at the retry.

Green from the start: "the turn that was faster told the customer of the meeting: it stands"; "a meeting that stood before the lost turn stays, also when the turn booked it again"; "a member's own cancel is not told as the AI's"; "the time of the run is over … tells the customer"; "a failed message is queued again, whoever wrote it"; the two cases of "another text for a draft is theirs". They hold what must not change.

## Done when

1. **Each of 1, 2, 3 has a test that was red**: the table above. The other red lines of outcome 1 say the same of the meeting (`[ 'confirmed' ]` for `[ 'cancelled' ]`, a live hold too many) or of the notice (`[]` for one), but for the repeated run (`expected undefined to deeply equal { Object (again) }`) and the run that must fail (`promise resolved "undefined" instead of rejecting`).
2. **1 through `runReply`, scripted model, real booking tools** (`lost-turn.test.ts`, 22 cases): a member answers, a member pauses, the customer opts out, another turn answers (also one written without knowing of the booking); the calendar event; a meeting from before; one cancelled in the lost turn; a moved one; the failed take-back; neither take-back nor notice possible; the repeated run; another conversation of the lead.
3. **2 and 3 through the API with roles of the tenant's own** (`inbox-send-rights.test.ts`, 16 cases): read only; read and update without create; create without update; all rights; locked body, author, preview; conditional create rules; unreadable message or lead; the limit by sends and by retries. For a refusal the row, the record (body, preview, author, version) and the outbox events are compared before and after.
4. **Checks of the plan**:
   - New files, on the final tree: `2 of 2 new test files, 38 passed, 0 failed, 0 skipped`; time in the full verify `17.7 s (at most 20)`.
   - The existing suites: `Test Files 126 passed (126)`, `Tests 2247 passed (2247)`, exit 0 in 369 s. A small change of `job.ts` and `meeting.ts` (the cost of a read, F-4 below) came after that; the green full verify ran after it.
   - `pnpm kpi:k1 --gate`, on the final tree: `K1: 0 leaks (3426 cases, 0 failed …)`.
   - `--only typecheck`, `--only lint`, `--only check`: ok, and again inside the green full verify.
5. **Each guard taken out once**: 16 changes of the code, one at a time, before that same small change (what the run booked, a turn that named it, another conversation, the lease, a member's cancel, the last attempt, the member who holds the lead, the failed take-back; the update right, the condition, the right to send, the lead, the limit, the count of a retry, the edit, the locked fields). Each turned at least one new test red. All were put back.

## The ways out of `runReply` after a booking

| Way out | What becomes of the meeting |
| --- | --- |
| The turn is written with the model's own text | told by it when a tool named the meeting to the model; else taken back before the turn is written |
| Handover with a text to the customer | named in that text, or in the members' notice |
| Handover without one (draft, reply limit) | named in the members' notice; taken back when nobody gets that |
| Reply refused by the guard | taken back, as before |
| Says nothing, or a fixed text | taken back |
| Daily limit on a later attempt | named in the notice to staff; taken back when that is not due, held back or reaches nobody |
| `NoticeNotDue` | the same: the notice to staff goes with the second commit |
| `TurnLost` (paused, opted out, answered, gone) | taken back |
| An error or the time budget, not the last attempt | stays for the next attempt, which ends in one of these rows |
| The last attempt | named in the notice to staff; else taken back, also when the conversation was answered meanwhile |
| A repeated run that makes no turn (gate, claim, context, AI off, no model) | taken back once no lease is live; until then the run comes back |
| The take-back fails | staff are told that it stands; when that fails too, the run fails and is repeated |

A meeting cancelled at the customer's word stays cancelled. When the model's own text did not go out, staff are told at once, with its time.

## SHARED WITH TEVL2:

- `decideTurn`: signature and meaning unchanged. Its `run` (`TurnRun`) has an optional last member `meetings`; its answer (`TurnDecision`) an optional last member `namedMeetings`.
- `ReplyContext`, `extractLeadFacts`, `assessLead`, the lead settings: none.

## Jobs and billing stages

`inbox.reply` is the only job changed; none is added. It runs today in all four stages (`ok`, `past_due`, `restricted`, `shut`) while the tenant's status is `active`: neither the runner nor the job asks the stage. Everything added runs inside `runReply`. The retry and the approval queue `inbox.send`, as before.

## Assertions changed in existing tests

None. In `procedures/inbox.test.ts` the retry case also asks as a reader (403). `isolation/inbox.test.ts` is unchanged: it already asks a retry of another tenant's message and of an unreadable one (404), and nothing there said that the read right is enough.

## Deviations

- Files outside "Owns", as wiring: `ai/tools/providers.ts`, `ai/reply/handoff.ts`, the kind `inbox.handoff` and texts in two catalogs, `schedule/booking-callers.ts` (`bookingSeenBy` can read a cancelled booking), `packages/db/src/schema/tenant.ts`.
- Migration `3636_inbox_messages_sent_again.sql` (additive): no stored column tells how often a message was sent on a day. The next free number of the track is 3637.
- `inbox.messages.send` answers `FORBIDDEN` before anything is written also when `conversation`, `direction`, `author` or `body` of a message is locked for the member; it is one check with the other two.
- A retry also asks that the lead can be read, as a send does (`NOT_FOUND`).
- A create rule with a condition: an edit is judged as the member's own message; a retry on the stored message as well.
- This report was written a second time because the orchestrator edited another step's brief during the gate; no code changed in between.

## Skipped

None. No live check belongs to this step.

## Searched and used

Nothing generic was built, so no package was searched. Used: `cancelBookings`, `mayWrite`, `evaluate` of `@erp/records/expr`, `notify`, `recipientAccess`.

## Reading material

- `origin/claude/compassionate-lovelace-r7jxjf:autobuild/reviews/chain-f/D-ai-inbox.md`
- `origin/claude/chain-f-records-2:autobuild/reviews/chain-f/D-ai-inbox.md`
- `e7281f273`, `40cb3631e`

Nothing was merged or cherry-picked from those branches.

## FINDINGS:

- F-TINB4-S08e-1: inbox, the send job after a written turn; medium; not repaired here (outside this step's files); for a later step of this track.
- F-TINB4-S08e-2: inbox, the reply job's last attempt; low; not repaired here; for a later step of this track.
- F-TINB4-S08e-3: `packages/server/test/assistant/screens-hostile.test.ts`, "screens.check answers the largest and the strangest screens without a 500", red in 1 of 2 full runs (`expected 400 to be 200`), passes alone.
- F-TINB4-S08e-4: `packages/server/test/inbox/marked-notice.test.ts`, "counts under the cap" and "a flood of forged mails keeps no notice of another customer back": in the first full run over their limit of 5,000 ms (5,012 and 5,009 ms). Alone 2,308 and 2,265 ms on the tree before, 2,477 and 2,311 ms with this step then. The added read was taken out of that path (2,372 and 2,245 ms alone); in the second full run the first took 3,622 ms.

## Full verify

First run: `exit 1 in 2737 s`, `Tests 3 failed | 84549 passed | 62 skipped (84614)`: the three red tests are F-3 and F-4 above. Repaired as F-4 says and the test database built anew, the second run was green: `Tests 84550 passed | 62 skipped (84612)`; the two tests fewer are the two repeated cases taken out. `ai/kpi.test.ts` (KINB9) was green in both.

Verify: exit 0 in 2634 s
