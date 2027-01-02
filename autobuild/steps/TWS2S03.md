# TWS2S03 · What was left half done, and what was cancelled

First read autobuild/steps/TWS2-COMMON.md.

## Outcome
No held entry of a booking stays held, and a cancelled booking takes its outcome back, whoever cancelled it and however.

## Read
- autobuild/SPEC.md Q45.204; sites/booking/finish.ts (S02); sites/entries/{job,clean-job,store}.ts; schedule/{book,sweep,jobs}.ts; packages/server/src/jobs/index.ts; docs/HOWTO.md on `defineJob` and `defineSchedule`

## Interfaces
1. `sites.bookings.settle`, every 5 minutes for tenants with `sites.booking`: entries of kind `booking`, `held`, older than 2 minutes, oldest first, 200 a run, `again` when full. The hash and the slot come from `reference`. If `callerBookings` for that hash holds that slot: `finishBooking`; else `closeEntry(…, 'not_booked')`. A hold of that caller in state `held` and younger than the schedule's own limit means "being written": leave it for the next run. It runs also in `restricted` and `shut`.
2. Taking back: on the event `schedule.cancel { bookingId }` a job finds the outcome by (`booking`, bookingId) and calls `changeSiteOutcome(tx, id, { takenBack: true })`. A member who sets the record to cancelled by hand causes no such event: the settle job also looks at counted booking outcomes whose booking has not begun, in turn, and takes back those whose record is cancelled. A tenant without such an outcome costs one read. A cancel that comes before the outcome is recorded: `finishBooking` reads the record and records it as taken back.
3. Both jobs registered where the entries' are, with their isolation cases and `registerRecordReaction` where the check asks.

## Done when
- Kill tests at every seam, run twice, run at the same moment as the route and as a withdrawal of consent: 0 held entries left after the job, 0 doubled outcomes, 0 outcomes `granted` after a withdrawal (with `fakeVisitors()`).
- Cancelled by the visitor, by `schedule.cancel`, by hand in the record, by deletion of the record: the outcome is taken back or emptied as `sites.forget` does it.
- `static.sh` green; the tests of packages/server/test/{sites,schedule,jobs,isolation}.

## Out of scope
Mail, script, KWS10.
