# TWS2S02 · A booking, stored first

First read autobuild/steps/TWS2-COMMON.md.

## Outcome
`POST /_s/book` books an offered time for the visitor. What they typed is stored before the booking is made, and booking, outcome and the release of the entry hold together whatever is lost on the way.

## Read
- autobuild/SPEC.md Q45.204, "Where the track starts"; packages/server/src/sites/entries/{form,store,fields,answers,day}.ts; sites/outcomes.ts
- schedule/booking-callers.ts (`bookOffered`), schedule/book.ts (`bookSlot`, `callerBookings`), schedule/holds.ts
- packages/server/src/sites/booking/ (S01)

## Tests first
- Ten visitors on one time: one booking, nine `taken` with new times.
- The same sending twice, and 20 at once from different addresses: one entry, one booking, one outcome, the same answer.
- Book, cancel, then the first request once more: nothing is booked again. The same under a newer cookie.
- A process that dies after each of: the entry, the booking, before the last change; then the same sending again.
- Another caller's slot, a slot never offered, a used ticket with other words.
- One address, and one person with many addresses, cannot use up a site's day.

## Interfaces
1. `DOOR_RULES`: `booking` (20 an hour an address, 400 an hour the site, proof after 60, `usedBy: 'caller'`; `CALLER_KEEPS` names it already) and its driver. The door counts sendings, a typing error among them; the five bookings an hour of Q45.202 are counted by point 3.
2. Order: door; place; mode `open`; fields (name, and e-mail or phone; `note` at most 2,000; the slot; by the rules of `readFields`, errors beside the field, 422; a malformed slot is the same as an unknown one); the token from the cookie (none: `{ state: 'again' }`, times are asked for anew); the ceilings; the entry; the booking; the finish.
3. **Ceilings**, by `countDoor`, each only while the one before held, counted for a new sending only and never for a replay: 5 an hour and 5 a day an address, 10 a day a /56, 20 a day a /48, 3 a day a person (a hash of the normalised mailbox and of the phone's digits: `emailDetail(...).same` and `phoneDetail(...).same` of booking-callers.ts, exported for this), then the site's day. The site's number is a **setting** of the module `sites` in the settings registry, `booking.per_day`, start value 30, 0 to 500, scopes `tenant` and `preset`, editable by the company; no table, no form of ours. The first one over it in a day queues `job.sites.bookings.full` (the topic as text, as `queueTelling` of entries/day.ts does it); S03 builds the job.
4. **Not taken, but not lost.** `suspect` of the door, or a ceiling: no time is taken, no mail, no outcome. The attempt is stored with `storeEntry` as `kind: 'booking'`, `hold: false`, `suspect: true`, `reference` the slot alone: the company is told and sees it as it does suspect forms, can accept it (a lead is made, without an outcome) or discard it, and it goes after 30 days. The answer is `{ state: 'call_us' }`, the same for every reason; at the site's ceiling the page may say that no more times are given today. Above 50 stored attempts a day a site nothing more is stored. TWS8's files need no change for this; if one does, stop at the plain refusal without storing, and say so in the report.
5. One change: `claimCommand` with the digest, `storeEntry` (`kind: 'booking'`, `hold: true`, `reference: '<slot id> <hash>'`, 82 characters), `completeCommand`. **A replay reads the entry first**: `held` with this very slot and hash goes on; `received` or `done` answers from `liveBooking`, or "nothing is booked"; `failed`, or another hash, answers `again`. None of these books.
6. `bookOffered` gets a command of the server for a `website_visitor`, a member of the caller and not of the input (the entry's id), and hands it to `bookSlot`. For the inbox and the assistant nothing changes: their tests stay as they are. A booking of that command that was cancelled is never answered as live, and never made again. `title` is the section's `meeting` in the language of the page, `notes` the note. No transaction open. Not begun when more than 20 s passed since the request came in.
7. `finishBooking(db, entryId, booking)` in `sites/booking/finish.ts`, used by the route and by S03's job: one change with `recordSiteOutcome` (`via: 'booking'`, `sourceId` and `recordId` the id of the booking's record, `kind: 'booking'`, trace and place from the entry read inside the change, in the order of locks) and `releaseEntry`. The entry is locked and read: with this very outcome already, there is nothing to do; still `held` while the outcome is another entry's, it is closed as `repeated`; `person_erased`: the booking stands and its outcome has no visit; ended for another reason: the booking is cancelled and the answer is "try again".
8. Refusals: the entry is closed with the code; `schedule_slot_taken`, `_unavailable`, `_day_full`, `_not_offered` answer `{ state: 'taken', slots }` with new times; `schedule_caller_booked` shows the booking they have. What the record store refuses by throwing (`ValidationError`, `ForbiddenError`) closes the entry with a code and answers `closed`, as do the company's own limits. Only a database without an answer leaves the entry held and says "try again".
9. Booked: the cookie lives until the booked end; `{ state: 'booked', booking }`. Without script 303 to `GET /_s/book/done`, which reads the live booking by the cookie (`liveBooking`) and shows nothing without one.
10. The procedures that read entries give `reference` of a booking as its slot alone (`packages/server/src/sites/entries/read.ts`, a file of TWS8: that one place, named in the report), with a test over every procedure that answers entries.

## Done when
- The tests above, over the real app, and: no booking without an entry; the answer names no other person and no id but the booking's own; a marked value in every field, looked for in every table, stands in the entry and in the record store's own places alone (invariant 2), which the report lists for S08.
- Every ceiling has a test at its number and one above it, with the two kinds of stored entry; the setting is read, changed and bounded by the registry's own tests.
- `static.sh` green; the tests of packages/server/test/{sites,schedule,isolation}, packages/settings-registry and the inbox tests that book.

## Out of scope
The job (S03), script and looks (S04), mail (S06).
