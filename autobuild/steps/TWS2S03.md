# TWS2S03 · What was left half done, and what was cancelled

First read autobuild/steps/TWS2-COMMON.md.

## Outcome
No held entry of a booking stays held, and a cancelled booking takes its outcome back, whoever cancelled it and however.

## Read
- autobuild/SPEC.md Q45.204; sites/booking/finish.ts (S02); sites/entries/{job,clean-job,store}.ts; schedule/{book,sweep,jobs}.ts; packages/server/src/jobs/index.ts; docs/HOWTO.md on `defineJob` and `defineSchedule`

## Interfaces
1. `sites.bookings.settle`, every 5 minutes. Feature `core` and `account: 'records'`, as `registerSiteEntryJobs` has them: with the key `sites.booking` switched off, and in `restricted` and `shut`, what was begun still ends. A tenant without such an entry costs one read. Oldest first, 200 a run, `again` when full:
   - entries of kind `booking`, `held`, older than 2 minutes. What was made is found by the entry's own command (`holdOfCommand`, null user, the entry's id), whatever time and state it has by now: a booking moved, cancelled or over still gives `finishBooking`, so that the enquiry becomes a lead; a cancelled one is recorded as taken back. No hold: `closeEntry(..., 'not_booked')`. A hold `held` and younger than the schedule's own limit is being written: the next run.
   - entries of kind `booking` that ended as `failed` in the last day, not as `person_erased` or `repeated`, whose command has a live hold (the route booked after the job had closed it, then died): the booking is cancelled by the system.
   - without a usable binding of the schedule an entry is closed as `no_schedule` after one day, and not before.
2. Taking back: on the event `schedule.cancel { bookingId }` a job finds the outcome by (`booking`, bookingId) and calls `changeSiteOutcome(tx, id, { takenBack: true })`. A member who cancels the record by hand causes no such event, but the schedule's sweep then sets the hold to `cancelled`: the settle job takes back every counted booking outcome whose hold (`tenant.schedule_holds`) is `cancelled`, found by that join and without a walk.
3. `sites.bookings.full` (queued by S02, point 3): the company's administrators are told once a day that the day's number of bookings was reached, as the day's limit of the forms is told, with the number and where to change it.
4. The jobs registered where the entries' are, with their isolation cases and `registerRecordReaction` where the check asks.

## Done when
- Kill tests at every seam, run twice, run at the same moment as the route, a repeat of the sending, an erasure and a withdrawal of consent: 0 entries held after the job, 0 doubled outcomes, 0 live bookings without a lead or a lead in work, 0 outcomes `granted` after a withdrawal (with `fakeVisitors()`). Among them by name: the job closes, the route books, the process dies; an erasure between entry and finish; a booking moved by a member before the job; a booking over before the job.
- Cancelled by the visitor, by `schedule.cancel`, by hand in the record, by deletion of the record: the outcome is taken back, or emptied as `sites.forget` does it.
- The key switched off and the binding removed while an entry is held.
- `static.sh` green; the tests of packages/server/test/{sites,schedule,jobs,isolation}.

## Out of scope
Mail, script, KWS10.
