# Review of TSCH2S06b: the whole booking flow, the architecture section, brief corrections

Verify: exit 0 in 1312 s

1510 test files passed (28 skipped), 57819 tests passed (50 skipped). One full run after my last change, nothing beside it; only this
report was written after it. It took longer than the 1,000 s of the gate; no test failed. (`autobuild/FINDINGS.md` has the builder's
line on this step's run time; I may not edit that file.)

I read the diff with the `autobuild` folder left out, and opened the builder's report only after my own findings were settled.

## Found and changed

1. **Medium: a handover could tell a customer of a meeting in the past.** `liveBooking` decided what is live by the time of the hold.
   A member may move the booking's record, and its hold follows only with the next sweep (up to 10 minutes later). In between, a
   booking moved into the past was still "live", and the customer got "You have a meeting with us on" with a past time. The new test
   showed exactly that before the repair.
   - `packages/server/src/schedule/booking-callers.ts`: `liveBooking` leaves out a booking whose record is over. The members' text
     (`bookingSeenBy`) had this rule already; both now use one function, `isOver`.
   - `packages/server/test/schedule/calendars-flow.test.ts`: one new case through `runReply`. It fails without the repair. It also
     covers that the members' text says nothing of a booking that is over, which `docs/DECISIONS.md` stated without a test.
   - `docs/DECISIONS.md`: one line, `TSCH2S06b (review)`.
2. **Small: the architecture section did not name `bookingSeenBy`**, which the module exports. Added, with the rule of point 1.

The new test file now has 11 cases and takes 11.2 s in the full run (budget 15 s).

## Plan changes needed, beside the builder's list

I read the seven briefs and the shared page against the code. The builder's corrections I checked are right. Missing:

- **TSCH2S08b** (the builder says "none"): `packages/server/src/connectors/types/calendar-inputs.ts` holds the input checks both calendar
  connectors share (calendar id, page token, lengths, times). Add it to point 2 and to "Owns"; the pattern
  `{google,microsoft}-calendar.ts` does not match it.
- **TSCH2S07c** and **TSCH2S08a**: `liveBooking` goes by the record's end, `offerTimes` and `bookOffered` by the hold's. A lead whose
  booking was moved into the past is therefore told of no meeting, but still gets `schedule_caller_booked` until the sweep. Worth a
  look there; I did not change those two functions.

## Seen, left as it is

- The members' sentence comes from the inbox's catalog, which is English only, while the rest of a notification follows the reader's
  language. The brief allowed that catalog and only English exists today. It must move when a second language is added.
- A member who may not read a booking's times is still told "it stands" after the meeting is over, because the end cannot be read.
- The daily AI limit is not a handover in the code, so its notice does not name a live booking.

## Checked, no change needed

- **End to end:** the real procedures, `runReply` and the job run for both vendors against the existing fake. One create with the
  event's id on the hold, one delete, and no call in a second run are asserted exactly. The visitor's and the user's offers are compared
  with the whole list of free times, so a busy or taken time would show.
- **Mocking:** `book.ts` is wrapped only to make one cancel fail; everything else in it is the real code.
- **Handover rule:** all cases of the brief are there, and what is live is read after the cancel. A failed read never stops the
  handover. No booking gives the same texts as before. A draft is left as the AI wrote it.
- **Permissions:** the notification stores ids only, and the API does not answer its subject. The sentence is made through the reader's
  own store, only when they may read the conversation; hidden status, hidden start and no read right have cases.
- **Architecture section:** compared with the job, the link, the callers module, holds, offers, tools, prompt, procedures and the
  four migrations. Apart from point 2 I found nothing wrong.
- **Duplicates:** no second fake, flow or booking rule. The small script helpers in the new test repeat ones that other test files keep
  private, and those files may not be changed here.
- **Commands:** the step's test command passes (35 files, 676 tests), as do `--only typecheck`, `--only lint` and `--only check`.
- No frozen contract file changed, in the step or by me. Nothing was copied, so no `THIRD_PARTY.md` row is needed.
