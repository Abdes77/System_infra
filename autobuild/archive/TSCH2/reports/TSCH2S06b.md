STATUS: DONE

Verify: exit 0 in 1077 s

1,510 test files passed, 28 skipped; 57,818 tests passed, 50 skipped. One run, nothing beside it, after the last code change. After it only a line in `autobuild/FINDINGS.md` and this report were written.

New test time: 9.6 s

(`calendars-flow.test.ts`, the only file added, 10 cases, from the JSON report of that run.)

## Done when

- **Full verify:** the line above. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended `verify: ok` after it.
- **`pnpm test packages/server/test/schedule packages/server/test/inbox/ai packages/server/test/procedures/schedule-calendars.test.ts packages/server/test/procedures/schedule.test.ts`:** 35 files, 675 tests passed, run again after the verify. `calendars-flow.test.ts` has the flow case for `google_calendar` and `microsoft_calendar`.
- **`docs/ARCHITECTURE.md`:** new section `## Booking from the inbox AI and connected calendars (track TSCH2)`, 74 lines added, none removed.
- **`Plan changes needed:`** below.

## What was built

- **End to end, per vendor.** connect, tokens, choose, the job through `runJobsUntilIdle`, two AI turns through `runReply` (offer, then book), one create at the fake with the booking's id on event and hold, a visitor and a user who are offered neither the AI's time nor the busy span and get their own events, a cancel turn, one delete, and a second run with no call.
- **Seams.** The run found nothing broken between the steps, so no seam was repaired. The only behaviour change is the handover rule the brief adds.
- **Handovers with a live booking.** New `packages/server/src/inbox/ai/reply/meeting.ts`, called from `job.ts`. It reads the lead's live booking through a new `liveBooking` of `booking-callers.ts`, after the cancel of a booking the turn made.
  - Auto mode with a text: a catalog sentence names the time ("You have a meeting with us on ..."), or says there is a meeting without a time.
  - No text to the customer (draft, last failed attempt, reply limit): the members' notification `inbox.handoff` names it.
  - Cases through `runReply`: a cancel that fails once and a second refused reply; a cancel that works; a model error until the last attempt; an unbound schedule; no booking; draft turns; the reply limit; the AI's own handover; a booking without a time.
  - With the read switched off, five of these cases fail (tried, then restored). TINB3's tests pass unchanged.

## Deviations

Deviations:

- **Files outside the brief's list changed for the members' notice.** The inbox has no system note, only the notification, and a notification may store ids only (`docs/design/part-07.md` 2.4). So it stores the booking's id, and the body is completed when it is read, through the reader's own store. That needed small changes in `inbox/ai/reply/handoff.ts`, `notifications/kinds.ts` (`bodyDetail`), `notifications/render.ts` and `jobs/notifications-deliver.ts`. `generate.ts` and `commit.ts` did not change.
- **Unbound schedule: still nobody is told.** The brief names this as one of the three gaps and also says that a failed read says nothing. I followed the second. The handover happens with today's text and the booking stays live.
- **A draft the AI wrote is left as it is;** the members are told instead, because the draft may be approved days later.
- **`cancel_meeting` in the flow** is followed by a direct run of `syncCalendars` for "a second run makes no call": the queue has no event left to start one.

Reuse: nothing generic was needed, so no package search. The tests use the existing calendar fake, the inbox and procedure support and `storeTokens`. The two vendors' few lines of fake data are in the new file, because the ones in `schedule-calendars.test.ts` are not exported.

Skipped: none.

UI deferred: none. The existing notification list shows the longer body.

Flakes and timings: no test failed in the full run. It took over 1,000 s: `autobuild/FINDINGS.md` TSCH2-06b-1.

## Plan changes needed

Plan changes needed:

- **TSCH2S07a**
  - "Owns" lacks files its two "From the review" parts change: `packages/scheduling/src/text.ts`, `packages/scheduling/test/text-invisible.test.ts`, `packages/server/src/inbox/ai/guard/guard.ts`. `reply/generate.ts` must pass `provided.parts` to `guardReply`.
  - "Owns" names `inbox/ai/reply/{generate,job}.ts`; add `reply/meeting.ts` and `reply/handoff.ts`.
  - Case 13, "a turn whose guard fails leaves no booking it made": true when the cancel works. When it fails, the run is tried again and the booking can stay; the handover then names it.
  - Case to add: the notification `inbox.handoff` with a `bookingId` tells a reader nothing about a booking they may not read, or one of another tenant.
- **TSCH2S07b**
  - Lock order: `chooseCalendar` (`schedule/calendars/link.ts`) also updates holds. It takes the settings row, then the `schedule_calendars` row, then the holds.
  - The calendar job now locks the `schedule_calendars` row `for share` before a hold. It and `setHoldState` can wait for a hold row the swap deleted, so "wait for nothing the swap holds" is not exact. There is still no deadlock: `schedule_calendars` is `keep`, so the swap never touches it.
  - "Read": `tenant-tables.ts` lines 80-152 end before `schedule_offers` (line 154).
- **TSCH2S07c**
  - The module has two more functions: `liveBooking(caller, now)` and `bookingSeenBy(db, store, bookingId, now)`. Add them to cases 15 to 18 and 21: another caller's booking is never answered, a user gets `booking: null` from `liveBooking`, and `bookingSeenBy` answers only what the given store reads.
- **TSCH2S08a**
  - Point 1: examine `liveBooking` and `bookingSeenBy` too. Point 2: add `reply/meeting.ts`, `reply/handoff.ts` and `bodyDetail` in `notifications/{kinds,render}.ts`, which show a booking to members; the same files belong in "Owns".
  - Point 2, "a turn whose guard fails leaves no booking it made": as for TSCH2S07a case 13.
- **TSCH2S08b:** none.
- **TSCH2S09:** item 8 can name `packages/server/test/schedule/calendars-flow.test.ts` for Q37.52 to Q37.54 and Q37.58. "Do not change" already covers it.
- **TSCH2S10**
  - HOWTO "Book for a caller", "the three functions": there is a fourth for a caller, `liveBooking`. `bookingSeenBy` is for showing a booking to a member.
  - RUNBOOK "calendar events left behind" says the platform's own events never block time. Wrong: an event is left out only while its id is on a hold of the tenant and it lies inside that hold's times. After a restore, or when an old calendar is chosen again, left-behind events block their time until deleted by hand. The brief's last part corrects this for the restore only.
  - The DECISIONS line "the platform's own events never read as busy" has the same error.
  - The DECISIONS line on a refused reply: add that a handover names a booking that is still live (`TSCH2S06b:` lines).
- **TSCH2-common.md:** none.
