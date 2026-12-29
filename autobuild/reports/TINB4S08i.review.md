# Review of TINB4S08i (a meeting whose message never left does not stand unseen)

**Verdict: the step may ship with the repairs of this review. One limit of the brief is missed by 0.2 s:** the four test files took 45.2 s together in the full verify (at most 45). `unsent-meeting.test.ts` alone took 14.0 s (at most 20), which is what the gate measures. See "The time of the four files".

Verify: exit 0 in 2564 s

That run is of the final tree, on a test database built anew, with nothing beside it: 84,625 tests passed, 62 skipped, 0 failed; 2,146 files passed, 33 skipped. No file under `packages`, `docs` or `tools` changed after it began (checked by time). An earlier full run of this review, before the last work on the tests' set-up, ended `exit 0 in 2724 s`.

This report covers three readings. Two reviewers before me were cut off; their repairs were in the tree and are kept. I wrote my own findings down from the brief and the two diffs before I opened their note; the builder's report I opened after the first full verify.

## Found and repaired

Paths are below `packages/server/src/inbox/`. Each has a case that was red without the repair.

| | Severity | What was wrong | Repair | Case |
| --- | --- | --- | --- | --- |
| A | low | Any later text in the conversation hid an untold meeting from the sweep | `ai/reply/meeting.ts`: only a text that names it does | `unsent-meeting`, "the sweep looks at the conversations in which nobody was told, and at no other" |
| B | low | One failing meeting threw away the sweep's next run for rows that still wait | `sweep.ts` | `lost-turn`, "one meeting that can be neither taken back nor told of keeps no other from the sweep" |
| C | low (F-TINB4-S08i-5) | A "not told" notice although another conversation of the lead had told of the meeting | `ai/reply/unsent.ts` | `unsent-meeting`, "another message told the customer of the meeting: that one is lost gives no notice" |
| D | low to medium (F-TINB4-S08i-4) | The sweep queued a second send job for a message a gate holds back | `send/job.ts`, the same source hunk as main's ae1db4f05 | `unsent-meeting`, "a channel that stays paused ..." |
| G | low to medium (F-TINB4-S08i-4) | After the sweep took a meeting back, the customer's waiting message had no run | `ai/reply/{claim,job}.ts`, `sweep.ts` | `unsent-meeting`, "a run died after the booking and none follows ..." |
| H | low to medium | A turn in another conversation of the same lead could tell the customer that a meeting stands while the sweep, or the reply job, took it back. The lease guards one conversation only, so the text went out, and nobody was told afterwards | `ai/reply/commit.ts`: a text that names a meeting cancelled meanwhile is not written, and the run comes back. `ai/reply/job.ts`: it gives its own lease back first | `lost-turn`, "a meeting that is taken back while a turn in another conversation tells of it ..." (red: `expected undefined to deeply equal { again: { afterSeconds: 1 } }`) |
| I | low | The moment left open by H: a text written between the cancel and the look at it counted as "never told", so staff did not hear that the meeting is off | `ai/reply/meeting.ts` (`live_said`) | `lost-turn`, "a text that told of the meeting in the moment it was taken back ..." (red: `expected [] to deeply equal [ StringMatching{…} ]`) |
| J | low to medium | D covered the held message, not the one waiting behind it: the sweep queued another job for that one every five minutes, each looking again every two seconds, for as long as the first was held | `sweep.ts`, `send/job.ts` (`pendingPredecessorSql`, one condition for both) | `unsent-meeting`, "a channel that stays paused ..." (red: `expected 2 to be 1`) |

A, B, C, D and G are the earlier reviewers'; H, I and J are mine. The earlier reviewers' other changes in the tree I read and judged right: a turn refused as `overtaken` comes back, a meeting within the hour is told of after ten minutes, a cancelled meeting is looked for where somebody was told of it, and one failed notice keeps no other back.

**Guards.** 24 guards of the step and of the review were taken out one at a time; a case failed each time. At first one stayed green (the lease asked at the commit), because H now catches what its old case showed. It has a case of its own: "a turn that outlived its lease does not tell of a meeting whose conversation another run holds by then".

## What was owed

**a. The red case of `leads/unconfirmed-facts.test.ts`: neither a lost write nor an early read, but the test's own random word.** Each case marks its messages with `CASE` and six random characters. A digit beside three letters that are a currency's code (`CASE6Q6AUD`) reads as another currency, and `namesOnly` of `leads/fields.ts` then rightly drops the budget of that message.
- From the code: both assessments of the case would have had to lose their write, since the first budget was missing too. The word is the same in both.
- Reproduced: with a word ending in `7EUR` the case fails every time, with the same line (`expected undefined to deeply equal { amount: 700000, currency: 'USD' }`), and so does the one beside it.
- How often: 3,007 of 2,000,000 random words, 0.15 % a word. With letters only: 0 of 2,000,000.
- Repair: `unique` of `packages/server/test/inbox/support.ts` gives letters only. The test file is on the step's protected list and is unchanged. No product change. Three lone runs afterwards and both full runs were green.

**b. `packages/db/test/snapshot.test.ts`: the race exists.** In a scratch database, with schemas `pgboss_t_*` made and dropped beside it, `pg_dump` failed 25 times with `query failed: ERROR: schema "pgboss_t_…" does not exist`. The log of the red run is gone, so that this was its cause is inferred from the note. Not repaired: outside the track (F-TINB4-S08i-7).

**c. The time of the four files.** No case dropped, no limit changed.

| In the full verify | unsent-meeting | lost-turn | stranger-in-thread | visitor-bookings | together |
| --- | --- | --- | --- | --- | --- |
| before, as the note has it (verify 2,446 s) | 16.0 | 13.9 | 9.9 | 8.5 | 48.3 |
| first run of this review (verify 2,724 s) | 19.9 | 16.8 | 12.6 | 11.1 | 60.5 |
| final tree (verify 2,564 s) | 14.0 | 11.8 | 9.4 | 9.9 | **45.2** |

- Cheaper now: the published configuration is read once a file, the bindings too where no case takes them away (`published-once.ts`); a customer, an answered first mail and an offered time are stored as the ingest or an earlier turn leaves them (`ai/told-meeting.ts`); the conversation has an assignee; a reader's access is made once.
- What that weakens: `booking()` of `unsent-meeting` and `lost-turn` no longer runs `offer_times` before `book_meeting`. `visitor-bookings` still runs both.
- The figures follow the container, so runs of different hours do not compare. Run in turn at one time, the four took 61 to 70 s with the files as I found them and 50 to 51 s with the first part of the work; the second part took about another 7 %. What is left is the turns the cases are about.

**d. F-TINB4-S08i-6.** Its details stay lost, so I cannot say which fault it was. The brief's last question, asked of the reply job and the sweep, led to H, I and J, all repaired, and to F-TINB4-S08i-8, which is open. One of these is probably it.

## The brief's last questions

- **Known to nobody?** Lost, late, refused later, left as a draft, merged: no, staff are told. Still open: a conversation whose record is deleted has no one who may read it, so nobody is told (F-TINB4-S08i-3, read, not run). A mail that bounces is not heard of, as the builder's report says.
- **A notice of a meeting that is over or taken back?** No: hold and record are asked.
- **Can the sweep take back a meeting the customer was told of, or one of a turn at work?** Not one the AI told of; of a turn at work not in its own conversation, and in another one the text is held back (H). It does take back a meeting that only a member told the customer of in their own words, as the reply job does by the rule of TINB4S08e: the code cannot read that. Noted in `docs/DECISIONS.md`.

## Other checks

- `pnpm kpi:k1 --gate`: 0 leaks (3,429 cases, 0 failed; tables 126 of 126, procedures 302 of 302, jobs 67 of 67). It ran after the last change of product code.
- Typecheck, lint and check: exit 0, alone and in the full verify.
- A sweep with 200 conversations: 0.4 to 0.5 s alone, 1.0 s in the full verify (the test allows 2 s).
- Migration 3638 is additive. No secret, no copied file, no `THIRD_PARTY.md` row needed. No frozen contract file changed.
- Jobs: none added. `inbox.reply`, `inbox.send` and `inbox.sweep` changed and still run in all four billing stages. With G the sweep queues `inbox.reply`, which asks the model and answers the customer inside its own job.
- SHARED WITH TEVL2: none.

## FINDINGS:

- F-TINB4-S08i-6: inbox, reply job and sweep, low to medium: details lost; the faults found in its place (H, I, J) are repaired.
- F-TINB4-S08i-7: packages/db/test/snapshot.test.ts, set-up: `pg_dump` of `erp_test` fails when another test file drops its `pgboss_t_*` schema meanwhile; mechanism reproduced, red in 1 full run of the review before, green in both of this one. For the keeper.
- F-TINB4-S08i-8: inbox, reply job, low to medium, read, not run, not repaired: a reply run whose worker dies in its last attempt and that had booked nothing leaves the customer's message without an answer, and staff are not told; the sweep looks for meetings only. Outside this step; for TINB4S09.
- F-TINB4-S08i-9: the four files of the brief, 45.2 s together in the full verify against 45 s, on a slow container.
