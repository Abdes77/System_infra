# TINB4S08e review

Blind review. My own findings were written down outside the repository before the builder's report was opened; the brief and the diff were read first, each with a command of its own. Two faults repaired, one missing test added, four low points left (named by number, area and severity only; their details went to the coordinator).

## Problems found and what changed

### 1. Every meeting the AI cancelled and told the customer of raised a false notice to staff (correctness, medium) — repaired

`settleMeetings` runs before the turn is written and tells staff of every booking `openMeetings` reads as "cancelled without a word". Before the commit the turn row is not stored yet, so a turn that cancelled a meeting at the customer's word and answered them with its own text still read as such: staff got "This customer asked the AI to cancel their meeting, and it is cancelled, but the AI's answer was not sent", for each ordinary cancel and each moved meeting. The brief and `docs/ARCHITECTURE.md` say this notice is for a text that did not reach the customer.

- `packages/server/src/inbox/ai/reply/job.ts`: the settle of a turn whose own text is written next passes the run's cancels as `said`, and `settleMeetings` leaves them out. A lost turn (`made`), a turn with a fixed text or none, and a failed commit (`cancelledNow`) tell staff as before.
- Test, red before the repair: `packages/server/test/inbox/ai/lost-turn.test.ts`, "a turn that cancelled a meeting and told the customer so: staff get no notice that it is off" (`expected [ Array(1) ] to deeply equal []`, the array holding that notice). It also asks a repeated run.

### 2. A link rule let a member send again, and edit, what `inbox.messages.send` refused them (permissions, medium) — repaired

`assertMaySendAs` judged a create rule that has a link rule (`via`) on the message as it is stored only. A branch's condition was therefore asked of the AI's message, not of the message as the caller's own, which is what the store asks of a new record (permissions.md 4.2). A role whose branch condition holds on the AI's message alone got `FORBIDDEN` from `send`, and `200` from `inbox.messages.retry` of the AI's failed message and from `inbox.messages.approveDraft` with another text.

- `packages/server/src/inbox/leads.ts`: every condition of the create rule, also a branch's, is judged on the message as theirs; only whether the record a branch points to is readable is asked of the store on the stored message (the link is the same whoever writes), through `mayWrite` with a rule made of the open branches. A condition that does not compile refuses, whatever the others say. A retry still asks the whole rule on the stored message as well. `mayHaveCreated` and the new question share one helper (`askedAs`).
- Tests in `packages/server/test/procedures/inbox-send-rights.test.ts`: "the condition of a link rule is asked of the message as theirs, not as the AI wrote it" (red before: `expected [ 200 ] to deeply equal [ 403 ]`), and "a link rule lets its holder send, send again and give a draft another text" (green before and after: the repair refuses no rightful holder).

### 3. No test for the guard against guessing a hidden draft text (tests, low) — added

`approveDraft` compares the given text with the draft as the caller sees it, so a member for whom the text is hidden cannot confirm a guess by "the same text is no edit". Taken out, no test failed. Added: "who may not see the text of a draft cannot learn it by sending it as their own" (same text and another text both `403`, nothing changed; the draft as it is `200`).

### Left, not repaired

- R-4: inbox, AI reply job (meetings across conversations of one lead); low.
- R-5: inbox, AI reply job (lost turn after an opt-out); low.
- R-6: inbox, AI reply job (the lease); low.
- R-7: inbox, tests of the reply job's guards; low.

Each needs two rare things at once; none is a way across a tenant or user boundary.

### Documents

- `docs/ARCHITECTURE.md`: one sentence added to "The right to send" (link rules) and one to "No meeting is left that nobody was told of" (the cancel that is being told).
- `docs/DECISIONS.md`: two lines at the end, `TINB4S08e, review`.

## What was checked

- Permissions, as a member with less and less right: read only, update without create, create without update, locked `body` / `author` / `preview`, hidden `body`, a conditional create rule, a link rule with and without a condition, an unreadable message, conversation or lead, a staff session. After the repair of 2 no way to make a message leave by retry or by an edited draft asks less than `send`. An unchanged draft is still approved without the create right: the brief says so.
- What a refusal tells: `NOT_FOUND` comes before every other answer for a message, conversation or lead the caller may not read; `inbox_not_failed` and `inbox_send_limit` only to a caller with the rights (for an approval the limit is told to who reads and updates the conversation).
- The daily limit: one definition (`atSendLimit`, `takeSendPlace`), the count of a retry, the reset on another day, the lock order of a send, a retry and an approval (no cycle).
- The meetings: every way out of `runReply` in the builder's table, read against the code; `openMeetings` against the tables it reads (holds, offers and their life of 7 days, turn rows, notices held back by a cap); `takeBack` reaches only a live booking of the conversation's lead that the AI made, never a member's, another lead's or one a turn told the customer of.
- Each guard taken out, one at a time, tests run, put back (30 changes). Meetings, 15: 11 turned a test red; one is redundant with a second test in the same expression (equal behaviour); three had no failing test (R-7). Permissions, 15: 14 red; the one left is the second ask of the limit inside the approval's change, which only a race reaches.
- Migration 3636 is additive, in the track's block; `MEETING_NAMED` in `guard_codes` is read nowhere else; the new `inbox.handoff` variant is outside every cap and count (`subject.cause` absent).
- Rule 7: no file is copied from elsewhere; `THIRD_PARTY.md` needs no row.
- Frozen contract files changed by the step or by this review: none.

## Where the builder's report and I differ

- It lists "A meeting cancelled at the customer's word stays cancelled. When the model's own text did not go out, staff are told at once": on its tree staff were told also when the text did go out (1).
- "A create rule with a condition: an edit is judged as the member's own message": not with a link rule (2).
- "Each guard taken out once … each turned at least one new test red": three of the guards I took out in `job.ts` and `meeting.ts` did not (R-7), nor did the hidden-text comparison of `approveDraft` (3).
- Its F-TINB4-S08e-1 and -2 are not described there; I cannot say whether R-4 to R-6 repeat them.
- Its timing of the two new files in the full verify was 17.7 s; mine, with four cases more, 11.7 s: the machine, not the code.

## SHARED WITH TEVL2:

none. (`extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext` are untouched by this review; the builder's two optional members stand as its report says.)

## Commands

- `pnpm test packages/server/test/inbox/ai/lost-turn.test.ts packages/server/test/procedures/inbox-send-rights.test.ts`: `Test Files 2 passed (2)`, `Tests 42 passed (42)` (23 and 19 cases).
- The existing files of the plan's third check, one run: `Test Files 126 passed (126)`, `Tests 2246 passed (2246)`, exit 0 in 334 s.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (3426 cases, 0 failed; tenant tables covered 126 of 126; tenant procedures covered 302 of 302; tenant jobs covered 67 of 67)`, exit 0 in 266 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok (30.6 s, 10.6 s, 64.7 s). Lint was red once on the format of two lines of mine in a test, repaired.
- Full verify, alone on the machine, test database built anew first: `Test Files 2142 passed | 33 skipped (2175)`, `Tests 84554 passed | 62 skipped (84616)` (four more than the builder's run: the four new cases). `packages/server/test/inbox/ai/kpi.test.ts` passed in 18.7 s in this one reading; no second run was needed and no limit was changed.
- The time budget on `.tmp/tinb4-verify-TINB4S08e.json`: `success true, 2 of 2 files, 11.7 s (at most 20)`.
- No vitest, verify or server process of mine is left running.

Verify: exit 0 in 2352 s
