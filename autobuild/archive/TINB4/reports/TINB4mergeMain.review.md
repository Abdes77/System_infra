# Review of TINB4mergeMain (merge f5f1912d7: main d156b873f into TINB4 219a8b60f)

**Verdict: the merge may ship with the changes of this review, not without them.** Two of the four defects repaired were a MUST.

Verify: exit 0 in 2083 s

One full run, on a test database built anew, with nothing beside it: 84,469 passed, 62 skipped, 0 failed (the merge had 84,465; the four more are
the new cases below). After it no code or test changed: only `autobuild/plan.json` (one check added for TINB4S10) and this report.

**Independence.** My findings were written into a file of my scratch space before `TINB4mergeMain.md` or the merge's lines in `docs/DECISIONS.md` were opened.
`TINB4-common.md`, which the task named as a rule to read, has a section 7 that sums the join up; I had read that. Reviewed on Opus.

## Found and repaired (each with a test that was red first)

1. **MUST. After a merge, `cancel_meeting` cancelled both meetings.** The kept lead can hold two. The tool cancelled all of them, while the model had been told of the first only. "Another time" is a
   cancel, then a booking: a customer who wanted to move one meeting lost the other too, and nobody had asked for that. The merge report states "cancels both" as the rule; it is not a safe one.
   Now: with several meetings and none named, nothing is cancelled (`schedule_several_bookings` of `schedule/booking-callers.ts`), the model is told of all of them and to hand over, and the handover names all of them to
   the customer. The inputs of the tool are unchanged, because a test of TSCH2 holds them. The price: in this rare state a person cancels, not the AI.
   Test: `inbox/leads/merge-bookings.test.ts`, "a cancel that cannot say which is meant takes away neither".
2. **MUST. An assessment heard mail its receiving server calls forged.** On a lead nobody has proven yet (every mailbox but Google's, every domain without a DMARC pass) a message marked `automated` started an
   assessment, went to the model and could set the phone number, the facts and the status of the real customer's lead. TINB4S08c only stored the mark, because its reader was the bundle's; the merge gave the
   reader to the reply engine and not to the assessment. Now no assessment hears such a message on any lead (`unheardMail` of `inbox/lead-scope.ts`, before `unprovenMail`; `leads/job.ts`, `leads/fields.ts`).
   Other unproven mail counts as TINB4S08c decided. Test: `inbox/leads/forged-sender.test.ts`, "a mail the server calls forged is no word of theirs".
3. **SHOULD. A flood of forged mail hid ordinary customers' notices.** One count of 30 held both. Forged mail costs nothing and needs no used-up AI limit, so 30 an hour kept back every ordinary notice, its own
   email and the meeting it names, for as long as the flood went on. The closing notice (one email, a number) does not cover that well enough. Now `marked` and all other causes are each counted without the other, 30 each,
   with one closing notice for both. The most emails to one member grow from 31 to 61 an hour; the constant 30 is unchanged. This is a decision the owner's chain may want to know of.
   Test: `inbox/marked-notice.test.ts`, "a flood of forged mails keeps no notice of another customer back, nor the other way round".
4. **SHOULD. A refused reply did not take its booking back when a merge came between.** The tool looked under the merged lead's id, found nothing, and the meeting stood without a word to the customer.
   It now also looks on the lead the writer has now, for the booking of this turn only (`leadOfWriter` of `leads/merged.ts`).
   Test: `merge-bookings.test.ts`, "a reply refused after its turn booked and the merge moved the meeting".

No assertion of an existing test was changed, removed or loosened. Documents follow the code: `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, four new lines at the end of `docs/DECISIONS.md` that say what of the merge's lines they replace.

## Left open (low, not repaired)

- **A restore to a time before a merge** puts the bookings back on the merged lead (`schedule_holds` is `restore`) while the people stay with the kept one (`inbox_identities` is `keep`). Until the two are merged
  again the AI neither sees nor cancels those meetings, and the customer could book a second one. No stranger gains anything and members see the meeting. Read from the manifest and the code, not run. It is in the brief of TINB4S11 for the runbook.
- **Staff's notice names one meeting** when a lead has two (`bookingId` is one id).
- **Between steps 2 and 3 of a merge** a handover does not name the meeting (the merge report says so too).
- **A notice held back by a cap** does not name a live booking (the same).

## Checked and found right

1. **Bookings.** The row of `schedule_settings` is the first lock in every place that takes it (`writeHold`, `followRecords`, the sweep, Calendly, the calendar choice, step 2 of the merge), and nothing that holds an inbox lock asks for it
   afterwards: no circle, by reading; the two orders of a booking beside a merge are held at the lock by the merge's own tests. Holds and identities move in one transaction. A run cut off and repeated, step 7 going back to 2, and a chain of merges
   keep the answer of `leadMergedAway` right. Another tenant's hold with the same lead id does not move.
2. **Who may act.** Tools need `leadIsTheirs`, when given and each time they run; none after hours; a draft gets offers only; the assessment has none. Between steps 2 and 3 the lead of the conversation and that of the identity differ, so there are none.
   A visitor or a stranger reaches V's meeting only when a member's merge named them as that person (TINB4S04, S08b), and by email then still only with a proven sender.
3. **Staff.** Once an hour, conversation and cause; the emergency notice is outside every cap and not repeated by the attempt that hands over. A mail that proves nobody gets a turn that is told all of it.
4. **Nothing lost.** For every test file either parent changed I compared the lines it had added with the merged file: only counts and titles that had to change are gone, and in `calendars-flow.test.ts` the
   expectations that TINB4S06d replaces, which are now stricter (one notice of any kind). `isolation/schedule.test.ts` only gained a set-up; it takes the lead map away as TINB4S08 did. Restore counts 58 and 60 are right.
5. **Webhooks, API keys.** Webhook topics are a fixed list (`record.*` and the test), made with the store of the endpoint's role: no assessment, suggestion or people key leaves by them, and lead fields only as far as that role reads them. No new procedure is reachable with an API key.
6. **CSV dry run.** Same order as `create` of the store: locked and numbered values dropped, defaults, default entity, validation; a locked `legalEntity` field is still told nothing of, a locked required field still refuses without a name.
7. **Briefs and plan.** Every `protect` path of S08d to S11 exists and no check got weaker (`e2e` against the merge base is right, because main moves on).

## Briefs and plan, changed

- `TINB4-common.md` section 7, `TINB4S09.md` (attacks 14 and 16), `TINB4S11.md` (the caps, two meetings, the restore line): as repaired above.
- `plan.json`, TINB4S10: a check that builds the test database anew before its full verify, as section 1 of the common file asks of every builder. `ab.mjs validate`: valid. The command was run once by hand.

**The 2,400 s of TINB4S10: do not raise it.** The same tree took 2,239 and 2,083 s, so the spread of the machine is larger than what S08d and S09 may add (at most 10 and 20 s of tests). Rebuild the database first (now a check), keep the machine
quiet, and run a check that timed out again. If it passes 2,400 s twice on a quiet machine, the reason is main's own suite, and the keeper has to make that shorter.

## Results

| What | Result |
| --- | --- |
| The four new cases before the repair | red, each for its reason; the second meeting in the handover text red too |
| `server/test/{inbox,notifications,schedule,billing-stage}`, `isolation/{schedule,inbox}`, `api-contract` | 2,266 passed |
| `--only typecheck`, `--only lint`, `--only check` | exit 0 |
| `pnpm kpi:k1 --gate` | 0 leaks, 3,424 cases, tables 126 of 126, procedures 302 of 302, jobs 67 of 67; 226 s |
| Seconds in the full verify | `merge-bookings` 5.4, `marked-notice` 8.1, `forged-sender` 13.5 |

Not run: K2, K4, KINB1 (its full form cannot run, F-TINB4-mergeMain-1). The ingest is unchanged; an assessment asks one more short query per message on a lead nobody has proven.
The claims of the merge report that I checked hold, except "cancels both" as a safe rule and the shared cap.

FINDINGS: F-TINB4-mergeMain-review-1: `pnpm kpi:k1 --gate` took 226 s of the 240 s of its suite (as F-TINB4-mergeMain-3); the next isolation cases of any track may pass it.

For the orchestrator: a row for `autobuild/FABLE_OWED.TINB4.md`: `| TINB4mergeMain | independent review of the merge with main (booking rights, staff notices, forged mail) done on Opus; Fable second look owed | git log --oneline --grep '^TINB4mergeMain' |`.
Chain session A should know that notices of forged mail now have a cap of their own.
