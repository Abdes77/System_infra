STATUS: DONE

TINB4S08f: a stranger in an email thread moves nothing; the AI books three meetings a day for people only a website chat knows; a channel error reaches more than 200 administrators.

## Held on this tree before the repair

The three new files ran against a copy of `HEAD` (with the new columns in the database, which the old code does not know; the constant written as 3 in the copy).

| Point | Held | Test | Red line before | Repaired in |
| --- | --- | --- | --- | --- |
| 1 | yes | `packages/server/test/inbox/ai/stranger-in-thread.test.ts`, "from a proven address of their own / an address of their own that nobody proved / the customer's own address, forged: nothing moves, …" | `expect(await sent(v.conversationId), text).toHaveLength(1)`: `expected [ …(2) ] to have a length of 1 but got 2` | `inbox/ai/reply/{claim,job,generate,commit,handoff}.ts`, `inbox/{leads-resolve,lead-scope,ingest}.ts`, migration 3637 |
| 2a | yes | `packages/server/test/inbox/ai/visitor-bookings.test.ts`, "gives no name or address: …" | `expect(await meetings(...all)).toEqual([])`: got 8 | `schedule/{holds,booking-callers}.ts`, `inbox/ai/tools/schedule.ts` |
| 2b | yes | the same, "eight at once with names and addresses of their own: 3 are booked, …" | `toHaveLength(AI_VISITOR_MEETINGS_PER_DAY)`: `length of 3 but got 8` | the same, migration 3734 |
| 2c | yes | the same, "one address or number, however it is written, …" | `toHaveLength(1)`: `length of 1 but got 8` | the same |
| 3, `inbox/signals.ts` | yes | `packages/server/test/inbox/many-admins.test.ts`, "a provider that took the access away: …" | `ValidationError: validation failed`, `{ path: 'userIds', code: 'too_many' }` | `notifyChannelError` of `signals.ts` |
| 3, `inbox/routes.ts` | yes | the same, "an account whose route another tenant holds: the same" | the same error | the same helper |
| 3, `inbox/email/poll.ts` | yes | the same, "a mailbox that refuses its password: the same" | the same error | the same helper |

Paths are below `packages/server/src/`. Other red lines of point 1: the stranger's words in the customer's turn (`not to contain 'PLANTED-WORDS'`, both batch cases), a pause (`{ paused: 'ai', … }` for `{ paused: null, … }`: the reply limit, an emergency), nobody told (`expected [] to deeply equal [ [ 'inbox.unanswered', …(1) ] ]`), a second address in a mailbox that is not believed.

Green from the start: the two cases "nobody proved anything" (a contact form; a mailbox whose word is not believed). They hold what must not change. The flood case of `stranger-in-thread.test.ts` and the two isolation cases were written after the repair and were not run on the old tree.

## Done when

1. **Each point has a test that was red**: the table.
2. **1 through the poll's own path** (`processEmail`, `stageInbound`, `ingestStaged`) **and `runReply` with a scripted model** (13 cases): three ways into the thread, each asking for "not a fit", a person and a cancel with a booked meeting; nothing sent, no pause, the meeting stays, staff told once; then the customer writes, is answered, has the booking tools, and the stranger's words are not in the prompt. A batch with the stranger's mail before and after the customer's; mails between every answer; the reply limit; three runs at once; an emergency; a model that fails, also on the last attempt; a contact form and a mailbox that is not believed; a second address there; a flood against the caps.
3. **2 through the public widget routes** (3 cases): 8 sessions without a name or an address, some with one of the two; 8 with names and different addresses at once; a cancelled meeting still counts; the next visitor is offered times for the team to confirm; a customer known on another channel and the public booking page beside a used-up limit; 8 sessions at once with one address in four forms; the start form; the next day; one number in four forms.
4. **Checks of the plan**:
   - New files: `3 of 3`, 19 passed, 0 failed, 0 skipped; time in the full verify `14.1 s (at most 20)`.
   - The existing suites the change could break were run once before the last changes (269 files, 5,798 passed, 1 red: a test that lists the indexes of the schedule tables; my index was taken out again, the test not touched). All of them ran again, green, in the full verify.
   - `pnpm kpi:k1 --gate`: `K1: 0 leaks (3428 cases, 0 failed; …)`, with two added cases of `packages/server/test/isolation/inbox.test.ts`.
   - typecheck, lint, check: exit 0 each, and again inside the full verify.
5. **Each guard taken out once**, one at a time; its test failed each time: the other address; the unproven mail in a proven thread; the words left out of the customer's turn; the day's limit; one ahead per address; the call under the lock; the handover past the limit; the emergency once an hour; the assessment.
6. **KINB1** (the ingest writes one more column in a statement that ran before), three before and three after in turn, in copies with `DEFAULT_MAX_PASSES` at 1000: stored p95 before 2823, 2844, 2893 ms, after 2793, 2838, 2555 ms; `inbox.ingest` p50 before 56, 56, 55 ms, after 54, 55, 50 ms; 0 lost. Row in `docs/KPI_LOG.md`.

## SHARED WITH TEVL2:

- `decideTurn`: signature unchanged. A turn in which a website visitor picked a time that a person has to confirm (`RunMeetings.toConfirm`, a new member at the end) is now a handover, whether the model asked for one or not.
- `ReplyContext`: type unchanged. `input.history` and `input.unanswered` no longer hold a stranger's mail, except in the turn that only looks for an emergency in it. `readContext` has an optional last member `strangers`.
- `extractLeadFacts`, `assessLead`: signatures unchanged; the history they are given leaves out a stranger's mail (`unheardMail`). The lead settings: none.

## Jobs and billing stages

No job is added. Changed: `inbox.reply`; `inbox.ingest` (one column); what `inbox.leads.assess` hears; how `inbox.email.poll` and `inbox.routes.reconcile` tell the administrators. All of them run today in all four stages (`ok`, `past_due`, `restricted`, `shut`) while the tenant's status is `active`: neither the runner nor these jobs ask the stage. The new model call (a stranger's mail, for an emergency) is inside `runReply`; before, the same mail got a full turn.

## Deviations

1. **The model is still asked of a stranger's mail, for an emergency only.** The brief says it is asked nothing. The protected `packages/server/test/schedule/calendars-flow.test.ts` counts the model's calls and wants one or two for exactly such mails: a proven stranger alone in the customer's thread, a mail under the customer's address that proves nobody, and an emergency in such a mail, which must be read and reach the members. So the turn runs as one after hours does (`stay_silent`): no tool of a provider, and nothing the model writes or calls is used but an emergency, which is told to staff. My rule itself is as wide as the brief's.
2. **In a batch with the customer's own mail, the customer's is answered** without the stranger's words and without the booking tools. The same file asks for a turn there, and otherwise whoever writes right after every mail of the customer would silence the AI for them for good. An emergency in the stranger's mail of such a batch is not looked for; staff get the ordinary notice.
3. **Migration 3734, not 36xx**, for the column on `tenant.schedule_holds`: a file of 36xx runs on a new database before that table is made (3721). No branch on the remote used 3734 to 3739. The email column is 3637, as planned.
4. Eight sessions whose start form gives the same address land on one lead, and by the older rule of the website chat a lead with several visitors has no booking tools. Those get no meeting rather than one; the case of one among several is tested with the address typed in the chat, and with a session after that.
5. A cancelled booking counts for the day (`docs/DECISIONS.md`), so a visitor who moves a meeting uses two of the three.
6. `inbox/ingest.ts`, `inbox/lead-scope.ts`, `inbox/ai/reply/{commit,meeting}.ts` and the notice's kind and text are changed though not all are named under Read: the outcome needs them.

## Skipped

None. No live model call was made (no key in the build); every test uses the AI SDK's mock model.

## Searched and used

`libphonenumber-js` (installed, MIT) reads the phone numbers. Nothing else here is generic: thread rules, booking limits and notices are the platform's own. Reused: `provenThreadSql`, `leadPeople`, `commitTurn`, `tellUnanswered` with its caps, the after-hours turn, the booking lock of `writeHold`. No helper that cuts recipients into groups existed; the ones that exist cut the list off at 200.

## Reading material

`origin/claude/chain-f-records-2`, findings D4 and D5: both were reproduced here before any repair. The third point held at each of its three places.

## FINDINGS:

- F-TINB4-S08f-1: connectors (sign-in with a vendor), the notice of a refused renewal, severity medium: read, not run, not repaired (outside this step). Details went to the orchestrator.

## Full verify

One run, on a test database built anew: `Test Files 2145 passed | 33 skipped (2178)`, `Tests 84575 passed | 62 skipped (84637)`. `ai/kpi.test.ts` (KINB9) was green in it; the two slowest cases of `marked-notice.test.ts` took 2,963 and 2,808 ms of their 5,000. The path of a marked mail has no added read.

Verify: exit 0 in 2056 s
