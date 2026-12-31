STATUS: DONE

TINB4S08i: a meeting whose message never reached the customer, or whose run died, is told to staff or taken back; the seven smaller points of the two reviews are repaired.

## Held on this tree before the repair

The four test files ran against a copy of `HEAD` (`git archive`), on a database that already had the new columns, which the old code does not know. Paths of tests are below `packages/server/test/inbox/`, of sources below `packages/server/src/`.

| Point | Held | Test | Red line before | Repaired in |
| --- | --- | --- | --- | --- |
| S08e-1 | yes | `unsent-meeting.test.ts`: five ways a message ends (a member took over, the customer opted out, the last attempt failed, the channel is off, the channel is gone), each for a booking and for a cancel; a moved meeting; a handover that names one; a status that comes later or during the send; a draft left, discarded, approved and failed; a paused channel | `expect(await told(c)).toEqual([stands(slot)])`: `expected [] to deeply equal [ StringMatching{…} ]` | `inbox/ai/reply/{unsent,commit,job,handoff,meeting}.ts`, `inbox/send/job.ts`, `inbox/sweep.ts`, migration 3638 |
| S08e-2 | yes | the same, "a run died after the booking and none follows: the sweep takes the meeting back, not before that run is over"; "a run died after the cancel …"; "200 conversations of the day …" | `expect(await hold(slot)).toEqual(['cancelled'])`: `expected [ 'confirmed' ] to deeply equal [ 'cancelled' ]` | `leftConversations` of `reply/meeting.ts`, `leftOver` of `reply/job.ts`, `inbox/sweep.ts` |
| S08e-5 | yes | `ai/lost-turn.test.ts`, "a text in another conversation does not tell of the meeting because its time was offered there too" | `expect(await bookings(c)).toEqual(['cancelled'])`: `expected [ 'confirmed' ] to deeply equal [ 'cancelled' ]` | `openMeetings` of `reply/meeting.ts` (by the ids on the message) |
| S08e-6 | yes | the same, "the AI cannot answer and the customer opts out: the notice names no meeting that was just taken back" | `toEqual([expect.not.stringMatching(/cancel/)])`: `expected [ …(2) ] to deeply equal [ StringNotMatching /cancel/ ]` | `reply/job.ts` |
| S08e-7 | yes | the same, "a turn that outlived its lease does not tell of the meeting the next turn has just taken back"; and the other way round, "a turn that outlived its lease leaves alone what the turn under way has booked" | `expect(said).toContain('Hello, how can we help?')`: got `… Your meeting is booked. …`; `expected [ 'cancelled' ] to deeply equal [ 'confirmed' ]` | `TurnLost` `overtaken` of `reply/commit.ts`, `settleMeetings` of `reply/job.ts` |
| S08e-8 | yes (no test failed without them) | the same: "the AI cannot answer and the notice that names the meeting is held back: …" (settle after the commit); "the AI cannot answer and staff heard so within the hour: …" (settle before it); "the meeting of a turn under way in another conversation is left to that turn" (`elsewhere`) | green on `HEAD`; each red with its guard taken out | tests only |
| S08f-3 | yes | `ai/stranger-in-thread.test.ts`, "what another run answered between the gate and the claim is not answered again" | `expect(waiting).toContain('SECOND-WORDS')`: got the first message, which was answered | `claimTurn` of `reply/claim.ts`, `reply/job.ts` |
| S08f-4 | yes | the same, "a hundred mails of a stranger that say they are later do not hide the waiting one of the customer" | `expect(asked).toHaveLength(1)`: `expected [] to have a length of 1 but got +0` | `waitingBeside` of `reply/generate.ts` |
| S08f-5 | yes | `ai/visitor-bookings.test.ts`, "an address with what people paste around it is that address, for the limit and in the booking" | `toBe(email)`: `expected '<mail…@web.test>' to be 'mail…@web.test'` | `emailDetail` of `schedule/booking-callers.ts` |

## Done when

1. **Every way a message ends undelivered, for a booking and a cancel, through the real jobs** (`runReply`, `runSend`, `sweepInbox`; a member's takeover, discard and approval through the procedures): the table. No notice for a message that names no meeting, for a send tried again that arrives, for a meeting that is over or cancelled since, or one another message told of. A repeated send job and later sweeps add none.
2. **A run broken off after the booking on its last attempt**: taken back by the sweep; not within ten minutes, not under a live lease, not one the customer was told of, not one a member changed since. 200 conversations of the day with a meeting: 0.4 to 1.1 s a sweep alone on the machine, 1.3 s inside the full verify (limit in the test 2 s); 26 candidates for the 25 places of a run are drawn anew each time, so the one that waits is reached.
3. **Each has a test that was red**: the table. On `HEAD` 21 of the 26 cases of `unsent-meeting.test.ts` are red; the five green ones say what must give no notice or stay.
4. **Checks**:
   - The new file: `1 of 1 new test files, 26 passed, 0 failed, 0 skipped`; 14.4 s in the full verify (at most 20). With `ai/lost-turn` (12.7 s), `ai/stranger-in-thread` (7.7 s) and `ai/visitor-bookings` (7.6 s): 42.3 s together (at most 45).
   - The existing suites the change could break (`packages/server/test/{inbox,notifications,schedule,procedures/inbox*,isolation/inbox,billing-stage/matrix,request-path}`, `packages/db/test`; 288 files) ran before the full verify: the only red ones were nine cases of `unsent-meeting` and `stranger-in-thread` that passed their 5 s under that load. The new cases were made lighter (fewer at a time, the notices of one conversation read instead of all), and one added case of `stranger-in-thread` runs alone; no limit was touched. All green in the full verify.
   - `pnpm kpi:k1 --gate`: `K1: 0 leaks (3429 cases, 0 failed; tenant tables covered 126 of 126; tenant procedures covered 302 of 302; tenant jobs covered 67 of 67)`, with one added case of `packages/server/test/isolation/inbox.test.ts`, which was written after the repair and not run on the old tree.
   - typecheck, lint, check: exit 0 each, and again inside the full verify.5. **Each guard taken out once**, in a copy, one at a time; its test failed each time (22 guards; before the last change of the sweep's number and query): the send job's notice on a withheld, a failed and a late-refused message; another message told of it; a waiting message; a meeting that is over; the booking's record; the handover's text; both times of a moved meeting; the ten minutes; the draw; the lease given back, taken by `leftOver`, asked at the commit, another's left alone; a member's change; the notice read anew; the three of S08e-8; the page beside the page. Two that no test missed were redundant and were taken out of the query (`leftConversations`: the lease, asked by `leftOver`; `unsentMessages`: the hold's state, asked of the record).

## A provider that says later that a message was not delivered

Heard of today where a channel's webhook reports statuses (`applyStatuses`: WhatsApp, Messenger, Instagram, the test channel): the message becomes `failed`, and the sweep tells staff within five minutes. Not heard of by email: no bounce sent to the mailbox is read as a status of the message it answers, so a mail the server accepted and a later server refused stays `sent`, and nobody is told. The website chat has no delivery status either.

## SHARED WITH TEVL2:

None of the five changed in signature or type. `readContext`, which fills `ReplyContext`, also puts the customer's waiting messages into `input.unanswered` that a full page of later ones pushed out.

## Jobs and billing stages

No job is added. Changed: `inbox.reply`, `inbox.send`, `inbox.sweep`. All three run today in all four stages (`ok`, `past_due`, `restricted`, `shut`) while the tenant's status is `active`: neither the runner nor the jobs ask the stage. Nothing new sends to a customer or asks a model; the sweep takes a booking back and tells staff.

## Deviations

1. **Migration 3638 adds two columns to `tenant.inbox_messages`** (`names_bookings`, `names_cancelled`), where the brief expected an index at most. S08e-5 needs a mark on the text that names the meeting; `guard_codes` takes no ids by its check, and the shape of `inbox_ai_turns` is fixed by a test. Nullable, no default; null means "from before", so nothing an older version told is taken back. No index was needed.
2. No new text: the two texts of S08e's notice already say that the AI's answer was not sent, and that the meeting stands or is off. So `inbox/locales/en.json` is unchanged.
3. The send job writes the notice in a change of its own right after the message's end, not in the same one; what is cut off between the two is the sweep's.
4. S08f-4 is not repaired by "do not advance", which would leave a conversation waiting for ever when a counted message has no record any more, but by reading the waiting message by its place.
5. A message that waits for more than an hour in a paused channel, over a mailbox's hourly limit or as a draft counts as undelivered and is told of; it is still sent when that ends. The brief names drafts only.
6. Once per booking and state, as S08e's notice: a second lost message about the same meeting raises none.
7. `packages/db/src/schema/tenant.ts` and `inbox/ai/reply/unsent.ts` (new) are not named under Owns. In `ai/lost-turn.test.ts` the harness got a hook after a cancel, a finer choice of the script, and a `told` that renders the notices of the asked conversation alone (through the same reader's store and the same `renderMany`; the page of all notices grew with every case); no existing case or assertion was changed.

## Skipped

None. No live model call was made (no key in the build); every test uses the AI SDK's mock model.

## Searched and used

Nothing here is generic; no search was made. Reused: `openMeetings`, `leftOver`, `settleMeetings`, `tellMeeting`, `meetingRecipients`, `bookingSeenBy`, the notice `inbox.handoff` with its texts, the index of the messages' states.

## FINDINGS:

- F-TINB4-S08i-1: packages/db/test/isolation-probe.test.ts, its cleanup hook (`role "isoprobe_erp_test_owner" cannot be dropped because some objects depend on it`), red in 1 of 3 full runs, passes alone.
- F-TINB4-S08i-2: inbox, AI replies (what a turn is told of a very long thread), severity low: read, not repaired. Details went to the orchestrator.
- F-TINB4-S08i-3: inbox, meetings of a deleted conversation, severity low: read, not run, not repaired. Details went to the orchestrator.

## Full verify

Three runs to the end, each on a test database built anew.

1. `exit 1 in 2237 s`: `Test Files 1 failed | 2145 passed | 33 skipped`, `Tests 84615 passed | 62 skipped`. The one red file is F-TINB4-S08i-1: no test in it failed, and it passes alone. After it two test helpers were made cheaper (`told` of `ai/lost-turn.test.ts`, the number of visitors in the added case of `ai/visitor-bookings.test.ts`), for the 45 s. A start right after it was stopped by me within a minute for that.
2. `exit 0 in 2185 s`. In it a sweep of the case with 200 conversations took 1.6 s of the 2 s the test allows. So a run now looks at 25 instead of 50, and the query that finds them starts from the bookings; the change was tested, and the verify run again.
3. The final tree: `Test Files 2146 passed | 33 skipped (2179)`, `Tests 84615 passed | 62 skipped (84677)`. `ai/kpi.test.ts` (KINB9): p95 6,833 ms, 0 missing, 0 double (6,506 and 6,775 ms in the runs before). The two slowest cases of `marked-notice.test.ts` took 2,567 and 2,662 ms of their 5,000; the path of a marked mail has no added read. K1 ran once more after it.

Verify: exit 0 in 2134 s
