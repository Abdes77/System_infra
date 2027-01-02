# TWS2S02 · A booking, stored first

First read autobuild/steps/TWS2-COMMON.md.

## Outcome
`POST /_s/book` books an offered time for the visitor. What they typed is stored before the booking is made, and booking, outcome and the release of the entry hold together whatever is lost on the way.

## Read
- autobuild/SPEC.md Q45.204, "Where the track starts"; packages/server/src/sites/entries/{form,store,fields,answers,day}.ts; sites/outcomes.ts
- schedule/booking-callers.ts (`bookOffered`), schedule/book.ts (`bookSlot`, `callerBookings`), schedule/holds.ts
- packages/server/src/sites/booking/ (S01)

## Tests first
Ten visitors on one time: one booking, nine `taken` with new times. The same sending twice and 20 at once: one entry, one booking, one outcome. A process that dies after each of: the entry, the booking, before the last change. Another caller's slot, a slot never offered, a used ticket with other words.

## Interfaces
1. `DOOR_RULES`: `booking` (5 an hour an address, 200 an hour the site, proof after 10, `usedBy: 'caller'`; `CALLER_KEEPS` names it already) and its driver.
2. Order: door; place; mode `open`; fields (name, and e-mail or phone; `note` at most 2,000; the slot id; by `readFields`' rules, errors beside the field, 422); the token from the cookie (none: `{ state: 'again' }`, times are asked for anew); `suspect`: **nothing is booked and nothing is stored**, the answer is "call us", for a booking takes a person's time and cannot wait for approval as a form can; a ceiling of 30 new bookings a day a site by `countDoor`, same answer above it.
3. One change: `claimCommand` with the digest, `storeEntry` (`kind: 'booking'`, `hold: true`, `reference: '<slot id> <token hash>'`, 82 characters), `completeCommand`. Replay or `repeated`: go on with the stored entry, for the first sending may have died.
4. `bookOffered` with `title` = the section's `meeting` in the language of the page, `notes` = the note. No transaction open. Not begun when more than 20 s passed since the request came in.
5. `finishBooking(db, entryId, booking)` in `sites/booking/finish.ts`, used by the route and by S03's job: one change with `recordSiteOutcome` (`via: 'booking'`, `sourceId` and `recordId` the booking's record id, `kind: 'booking'`, the trace and place from the entry read inside the change, in the order of locks) and `releaseEntry`. An outcome that was there already belongs to another entry of the same booking: this entry is closed as `repeated`. An entry that ended as `failed` meanwhile for another reason than `person_erased`: the booking is cancelled for its caller and the answer is "try again", so that no booking stands without a lead.
6. Refusals: the entry is closed with the code; `schedule_slot_taken`, `_unavailable`, `_day_full`, `_not_offered` answer `{ state: 'taken', slots }` with new times; `schedule_caller_booked` shows the booking they have. Whatever the codes say of the company's limits (records full, schedule unbound) is `closed`.
7. Booked: the cookie lives until the booked end; `{ state: 'booked', booking }`. Without script 303 to `GET /_s/book/done`, which reads the live booking by the cookie (`liveBooking`) and shows nothing without one.

## Done when
- The tests above, over the real app, and: no booking without an entry, no entry of a dead process that the next sending does not finish; the answer names no other person, no id but the booking's own; the audit rows and events of a booking hold ids and codes only (a marked value in every field, looked for in every table).
- `static.sh` green; the tests of packages/server/test/{sites,schedule,isolation}.

## Out of scope
The job (S03), script (S04), mail (S06).
