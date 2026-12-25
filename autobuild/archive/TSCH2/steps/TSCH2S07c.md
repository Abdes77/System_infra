# TSCH2S07c · Hardening: attack cases of the booking callers (website visitor, signed-in user, lead)

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

Every way one kind of caller could use another's slot, booking, token or tenant through
`packages/server/src/schedule/booking-callers.ts` is tried by a test in the isolation world that fails when its guard is
removed (`autobuild/SPEC.md` Q37.58, Q37.55; KPIs K1, K2, TSCH2-KS5), and one rule says when a caller's booking is live.
TSCH2S07a did the inbox AI and the calendars.

**Decision: a caller's booking is live by its record, never by its hold** (decided with the brief corrections of TSCH2S06b).
A member may move the record; the hold follows only with the next sweep (`schedule/sweep.ts`, up to 10 minutes), and never
once the hold has ended. Today `liveBooking` goes by the record's end, but `offerTimes`, `bookOffered`, `cancelBookings`
(through `callerBookings` in `book.ts`) and the lock's check (`callerLimit` in `holds.ts`) by the hold's. For a lead or a
visitor, by the record as the system store gives it:

| Record | Hold | What holds |
| --- | --- | --- |
| over (moved into the past) | ends later | no meeting is named; times are offered; a new booking is made; a cancel is `schedule_nothing_to_cancel` |
| in the future (a past meeting moved ahead) | over | live: named with the record's time; offer and book are `schedule_caller_booked`; a cancel cancels it |
| in the future, another time | ends later | live, with the record's time |
| its times cannot be read | ends later | live until the hold's end, answered without a time (as today) |
| status `cancelled` | live | not live, but `schedule_caller_booked` without a booking until the sweep (as today) |
| cannot be read (not written yet, or gone) | live | not live, but `schedule_caller_booked` without a booking until the sweep (as today) |

The repair, in `packages/server/src/schedule/{book,booking-callers}.ts`: `callerBookings` reads the caller's holds that are not
cancelled whatever their end (the newest `GET_MANY_IDS_MAX`, answered by start time) and decides by the table, so all four
functions share one rule and `liveBooking` needs none of its own. `bookSlot` with a `caller` first lets that caller's `confirmed`
holds whose record is over follow their record, as the sweep would: in the same `commitChange` as the new hold, after the settings
row lock, each only if it is still the confirmed hold of the times that were read, through `writeHold` without the overlap and day
checks (a past time blocks nothing); their booking ids go into the audit detail. So the lock's check needs no exception, two calls
at once still give one booking, and no two live holds of a coming time overlap. The rules for a user, the sweep and the behaviour
of `writeHold` do not change; the tests of the earlier steps pass unchanged. Correct the sentences on this in
`docs/ARCHITECTURE.md` ("Booking for a caller"), and add one line `TSCH2S07c: …` at the end of `docs/DECISIONS.md`.

1. Add to `packages/server/test/isolation/schedule.test.ts` (keep every case), each titled `TSCH2 attack <n>: …` with a
   comment naming the line of code it guards, at least:
   15. a visitor of tenant A with a slot offered to another visitor, to a lead and to a user of A, and with a slot offered to
       the same token in tenant B: each `schedule_slot_not_offered`, no hold or record in A, B or C;
   16. a visitor cancelling with the booking id of another visitor, a lead, a member, a Calendly invitee and tenant B: the
       same answer as for an unknown id, every booking unchanged; `liveBooking` of a visitor and of a lead never answers
       another caller's booking, nor one of tenant B;
   17. identity: the hash read from `tenant.schedule_offers` or `schedule_holds.caller_key` used as a token, a short token, a
       lead id, conversation id or user id used as a token: refused by each function, `liveBooking` included, nothing written;
   18. a user without the create right books nothing and leaves no live hold; a user whose store cannot read, or can read but
       not update, a booking does not cancel it, and gets the refusal `schedule.cancel` gives the same user; the module makes
       no call of `scheduleRecords` for a user, and `liveBooking` answers a user `booking: null`;
   19. a user, a visitor and a lead at once on one slot give one booking; ten calls of one visitor at once on ten offered
       slots give one live hold;
   20. a visitor passing the `commandId` of a member's or a lead's booking gets neither that booking nor its data;
   21. no answer, thrown error, audit row, outbox payload (both tables of each pair) or job failure holds a visitor's token,
       its hash, a lead id or a caller key; a name, title or preference carrying markup or 10,000 characters is refused or
       reaches the calendar inert;
   22. the decision above: the table's first three rows, each through `liveBooking`, `offerTimes`, `bookOffered` and
       `cancelBookings` (the records moved through a store, the holds left behind); in the first, two `bookOffered` calls at
       once on two slots give one booking, and afterwards the old hold has its record's times;
   23. `bookingSeenBy` answers only what the given store reads: the notification `inbox.handoff` with a `bookingId`
       (`renderNotification`) says nothing of a booking the reader may not read, nor of one of tenant B planted in its subject;
   24. a user whose role has the status, the start, the end or the customer fields of the booking type hidden or read-only,
       on booking (`bookSlot`, `bookOffered`, `schedule.book`): the record store drops a field the caller may not write and does
       not refuse the save (`cancelBooking` was repaired for this in TSCH2S05a2), so no live hold may be left for a record
       that does not say so, and no answer may claim what was not saved.
2. Extend the row TSCH2S07a added to the boundary table of `docs/THREAT_MODEL.md`, or add one, for the booking callers: the
   boundary, the threat, the control, the proof (a test path alone). It says what the module cannot do: limit how many tokens
   one person makes, which the public endpoint must (TWS2).
3. Attack freely for a while beyond the list, reading the module as someone who wants another person's booking or a full
   calendar; add a case for each thing worth keeping, and say in your report what you tried.

A guard a case shows missing is repaired here with the case. A defect rated medium or higher that you cannot repair goes to
`docs/security/findings.json` as TSCH2S07a's brief says (ids of `autobuild/steps/TSCH2-common.md` "Ids carry the track").
Outside the track: your report under `For the chain session:`; flakes and timings a line in `autobuild/FINDINGS.md` (id
`TSCH2-07c-<n>`). Keep the cases fast (shared tenants, no sleeps).

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/SPEC.md` Q37.55, Q37.58
- `packages/server/src/schedule/booking-callers.ts`, `offers.ts`, `holds.ts`, `book.ts`; `sweep.ts` lines 1–40 and 171–240 (how a hold follows its record)
- `packages/server/src/inbox/ai/reply/meeting.ts`; `packages/server/src/notifications/render.ts` lines 160–235
- `packages/server/test/schedule/booking-callers.test.ts`; `packages/server/test/isolation/schedule.test.ts` lines 1–120 and TSCH2S07a's cases
- `docs/THREAT_MODEL.md` boundary table (`grep -n '^| ' docs/THREAT_MODEL.md | head -40`)

## Owns

- `packages/server/test/isolation/schedule.test.ts` (added cases); repairs in `packages/server/src/schedule/{booking-callers,offers,holds,book}.ts`, `packages/server/src/inbox/ai/reply/{meeting,handoff}.ts` and `packages/server/src/notifications/{kinds,render}.ts`, each with its case
- `docs/ARCHITECTURE.md` (the sentences on when a caller's booking is live), `docs/DECISIONS.md` (lines at the end)
- `docs/THREAT_MODEL.md` (one row), `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only); measurement output of `pnpm kpi:k1` and `pnpm kpi:k2`

## Do not change

- Every frozen file; the attack cases of TSCH and TSCH2S07a; the tests of TSCH2S01–TSCH2S07b (`packages/scheduling/test/text-invisible.test.ts` and `packages/server/test/schedule/guard-booking.test.ts` included); `schedule/sweep.ts`; TINB3's and TOAU's tests; `packages/server/test/procedures/schedule.test.ts`, `isolation/{jobs,procedures}.test.ts`, `billing-stage/{read-only-display,unclassified}.test.ts`; migrations; `tools/**`; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule` passes, with at least 24 distinct `it('TSCH2 attack <n>: …')` cases
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (in the background, one after the other: they share the test database)
- `node tools/checks/findings.mjs --schema` passes; `docs/DECISIONS.md` has a line that starts `- TSCH2S07c: `
- your report has `New test time: <n> s` (the added cases; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- The inbox tools and the calendars (TSCH2S07a); the restore lock (TSCH2S07b); a rate limit, an endpoint or a feature key.

## For the reviewer (independent: you did not see the work)

For cases 15, 16, 18, 20 and 22, revert the guarded line, see the case fail, restore it, and say which in your report. Check that
each case asserts what its title says, on the real database and real stores, and that no case was weakened to pass. Check the
repair against every row of the decision's table. A duplicate of existing code (a second isolation world, a second rule of
what is live) is a MUST finding: replace it with the existing code. Write only your review report.
