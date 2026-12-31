# TINB4S08i · A meeting whose message never left does not stand unseen

**If you review this step: do not open `autobuild/reports/TINB4S08i.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Read

`autobuild/steps/TINB4-common.md`; `packages/server/src/inbox/send/job.ts` (every way a message ends without being delivered); `inbox/ai/reply/meeting.ts` (`MEETING_NAMED`, `openMeetings`, `takeBack`), `inbox/ai/reply/{commit,job,handoff}.ts`; `inbox/sweep.ts`;
`inbox/ai/drafts.ts` (a draft that names a meeting and is approved, changed or discarded); the ARCHITECTURE section TINB4S08e wrote.

## Outcome

1. **The message that names a meeting does not reach the customer.** When the send job skips, withholds or finally fails a message of the AI that told of a booking or of a cancelled meeting, the members are told of the meeting: that it stands (or is off), when it is, and that the customer
   did not get the message. The booking itself stays, because a member now has the conversation or can reach the customer by other means; nobody but a member takes it back. One notice per message, also when the job runs twice; by the notices and caps that are there.
   A send that is tried again and then arrives gives no notice. A provider that says only later that a message was not delivered is treated as the failed send it is, where the code hears of it today; where it does not, say so in the report.
2. **A run that died for good.** A meeting booked by a turn whose worker died in its last attempt is found by the sweep, without another message of the customer, by the check TINB4S08e built (`openMeetings`), called and not written again: bounded per run, only of the run's
   tenant, and never for a turn that is still running or was written. What the reply job does with such a meeting, the sweep does.
3. **The points the reviews of TINB4S08e and TINB4S08f left open** (their `.review.md` in `autobuild/reports/`; F-TINB4-S08e-5 to -8 and F-TINB4-S08f-3 to -5, all low; the builder has their details from the orchestrator): each repaired by cause with a test that was red before, and the guards named there each get
   a test that fails without them. One that turns out not to hold is said so, with the run that shows it.
4. `docs/ARCHITECTURE.md` and `docs/DECISIONS.md` say 1 to 3; the lines in `autobuild/FINDINGS.md` are closed by the orchestrator.

## Owns

- The source files named under Read, `inbox/ai/reply/{claim,generate}.ts` and `schedule/booking-callers.ts` as far as point 3 needs them, a text in `packages/server/src/inbox/locales/en.json` and what its check asks for, `docs/{ARCHITECTURE,DECISIONS}.md`; an index only as a new additive migration (the next free number of `36xx`)
- `packages/server/test/inbox/unsent-meeting.test.ts` (new, at most 20 s); `packages/server/test/inbox/ai/{lost-turn,stranger-in-thread,visitor-bookings}.test.ts`: added cases only (these three with `unsent-meeting.test.ts` stay under 45 s together); `packages/server/test/isolation/inbox.test.ts`: added cases only

## Do not change

- Which messages the send job withholds, the customer's own texts, every other test; `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext`, on which track TEVL2 builds: name any change to one of the five under `SHARED WITH TEVL2:` (or "none").
- Nothing that sends to a customer or asks a model starts outside a job (`runJob`; board order 652). For every job this step adds or changes, the report says in which billing stages it runs today.

## Done when

- 1 for each way a message can end undelivered (a member took over, the customer opted out, the last attempt failed, the channel is gone or off), for a booking and for a cancel, through the real jobs; a message that names no meeting gives no new notice; a repeated job gives one.
- 2 with a run broken off after the booking on its last attempt; a run still at work and a written turn are left alone; 200 old conversations do not make one sweep long (say its time).
- Each has a test that was red before the repair; the report quotes the red line.
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- A screen; sending the message by another channel.

## For the reviewer (independent: you did not see the work)

Is there still any way a meeting made, moved or cancelled by the AI is known to nobody: the message lost, late, refused by the provider, left as a draft for ever, its conversation merged or deleted? Does a member get a notice of a meeting that is long over or already taken back?
Can the sweep take back a meeting the customer was told of, or one of a turn that runs at this moment? Take each guard out and see its test fail.
