STATUS: DONE

Model: fable

# TSCH2S08a: independent review A (booking callers, the AI tools' reach, the caller rule and lock, busy spans)

Independence: I started with the brief only. Every diff was read with `-- . ':!autobuild'`, and I opened no file
of `autobuild/reports/`, not by a search either, before or after my findings were written down.

Result: one defect repaired with a test (F-3730, low, busy spans), the three characters left over in `inertLine`
removed with cases, no defect found in the spot-checks, six things for the chain session.

## Done when

1. One full `pnpm verify`, in the background, after the last code change, nothing beside it
   (`.tmp/tsch2-verify.log`, last line `TSCH2-EXIT 0 in 1238 s`):

Verify: exit 0 in 1238 s

   1,512 test files passed (28 skipped), 57,883 tests passed (50 skipped). Over 1,000 s: line `TSCH2-08a-2` in
   `autobuild/FINDINGS.md`. After that run only `autobuild/FINDINGS.md` and this report were written; then
   `node tools/verify.mjs --only check` ran again: `verify: pnpm check ok in 54.5 s`, exit 0. Before the full run:
   `--only lint` exit 0 (8.0 s), `--only typecheck` exit 0 (33.1 s), `--only check` exit 0 (79.1 s).
2. `node tools/checks/findings.mjs --closed TSCH2S08a`: `findings ok: every finding of TSCH2S08a is closed by its test`;
   `--schema`: `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`;
   `--report`: `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`. All exit 0.
3. `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/server/test/inbox/ai`
   (run with `packages/server/test/procedures/schedule-calendars.test.ts` added): `Test Files 36 passed (36)`,
   `Tests 705 passed (705)`, exit 0 in 85 s. That was before a two-line lint repair in the new case; after it
   `pnpm test packages/server/test/isolation/schedule.test.ts packages/scheduling/test` gave 7 files, 112 tests passed,
   and the full verify ran all of them again.
4. The six points, the spot-checks and `For the chain session:` are below.

## Findings

| Id | Severity | What | State |
| --- | --- | --- | --- |
| F-3730 | low | A calendar that refused the sync for days blocked less each day: times after the end of its last read were offered and booked | repaired, `"step": "TSCH2S08a"`, `closedBy` `packages/server/test/isolation/schedule.test.ts` |

**F-3730.** `readCalendarBusy` (`packages/server/src/schedule/calendars/busy.ts`) answered only the spans of
`busy_cache`. The cache reaches to `busy_until` (the end of the last bookable day at the last read, plus 48 hours,
14 days at least). `busy_until` was written and never read. With a sync refused for more than about two days
(`http_401`, a revoked sign-in) every time after it was offered and booked as free, more each day; after the booking
horizon the calendar blocked nothing. Repair: one busy span from `busy_until` on, whenever the slot search at `now`
reaches past it (`searchWindow`), for the offer and for `bookSlot`'s re-check alike. Test: `TSCH2 attack 26 (F-3730)`,
a read made days ago, then a refused sync: no time after `busy_until` is offered to a member or to the AI,
`schedule.book` answers 422 `schedule_slot_unavailable`, `book_meeting` "no longer free" and leaves no hold; after a
read that works the same time is booked. Without the repaired line the case fails
(`expected [ …(376) ] to deeply equal []`); with it, it passes (0.7 s in the full run).
`node tools/checks/findings.mjs --report --write` rewrote `docs/BUILD_REPORT.md`
(`- Security: 38 findings, 32 closed by a test, 5 accepted, 1 open (F-18).` and the row of F-3730).

Not changed by it: a chosen calendar that was never read (`busy_until` null) blocks nothing, as before. See Deviations.

**Left over from TSCH2S07a.** `inertLine` (`packages/scheduling/src/text.ts`) now also removes U+00AD, U+061C and
U+2060, and no other character. Cases beside the others in `packages/scheduling/test/text-invisible.test.ts`
(the three run through the same seven assertions; their neighbours U+00AC, U+00AE, U+061B, U+061D and U+205E are
kept). Without the change four cases fail (`removes U+AD`, `U+61C`, `U+2060`, `is empty when nothing else is there`).

## The spot-checks (TSCH2S07a, TSCH2S07c)

Each guard was reverted in the source, the case run alone (`pnpm test <file> -t '<title>'`), and the file restored
from a copy (`git status` clean of them afterwards). Every case failed with its guard reverted. No finding.

| Case | Guarding line reverted | Result |
| --- | --- | --- |
| 1 | `inbox/ai/tools/schedule.ts` `toolsOf`: the `BookingCaller` is built from `turn` only, and the `z.object` inputs drop other keys. Reverted: inputs passed through, `db` taken from an input's `tenantId` | fails: `expected undefined to match object { state: 'confirmed', … }` (the booking went to B) |
| 3 | `schedule/offers.ts` `isOffered`: `caller_key = $3` | fails: `'status: applied\nBooked: …'` instead of rejected. Case 15 fails too; case 2 passes (the tenant is the transaction's) |
| 15 | `isOffered`: `caller_kind = $2` | fails: `{ status: 'booked' }` instead of refused (case 3 passes: it does not test the kind) |
| 4 | `booking-callers.ts` `cancelBookings`: `ownBookings(reach, now)`, the caller's own holds by kind and key. Reverted: every coming booking of the tenant | fails: `'status: applied\nCancelled: …'` instead of rejected. (Dropping kind and key in `callerHolds` instead fails earlier, at the offer: not at the asserted line, so I used this one) |
| 16 | `cancelBookings`: `record.id === bookingId` only narrows the caller's own. Reverted: an id is cancelled directly. And `liveBooking`'s `ownBookings` reverted the same way | fails: `[ { status: 'cancelled' }, … ]` instead of eight refusals; `liveBooking` answers a booking instead of `null` |
| 18 | `booking-callers.ts` `reachOf`: `if (caller.kind === 'user')` (own store and actor) | fails: `promise resolved "{ status: 'booked' … }" instead of rejecting` |
| 20 | `bookOffered`: `const sent = holder === null ? … : undefined` | fails. With the owners in the case's order it fails at the first owner (a user) with the record store's `ValidationError` for a reused command id, a second guard; with the lead first (order changed for the run only) it fails at the asserted line: `repeated` is true |
| 22 (1st) | `book.ts` `callerBookings`: the record's span; and `hold`: `overHolds` before `writeHold` | both fail: `liveBooking` answers the over meeting; with no `overHolds`, `expected undefined to match object { repeated: false }` |
| 22 (2nd) | `followRecords`: `if (locked.length === 0) throw …` | fails: `{ status: 'booked' }` instead of `schedule_unavailable` |
| 22 (3rd) | `callerBookings`: the record's span | fails: `booking: null` instead of the moved meeting |
| 22 (4th) | `callerBookings`: `!cancelled` | fails: a cancelled record answered as live |
| 23 | `booking-callers.ts` `bookingSeenBy`: `store.getMany` with the reader's store. Reverted: the system store | fails: the body names the meeting |
| 6 | `holds.ts` `writeHold`: `if (booked.length > 0) return { refused: 'schedule_caller_booked' }` | fails: both booked |

Concurrency. `underLock` of the isolation file holds the settings row lock on a connection of its own and lets go
only when `pg_locks` shows the asked number of other sessions waiting for that row. With `for update` removed from
`LOCK` in `holds.ts`: cases 6 and 19 fail with `only 0 of 2 (3) writers waited for the lock`; both cases of
`TSCH2-KS3 calls at the same moment` (`ai-tools.test.ts`) fail with two bookings; both `concurrent calls` of
`caller-holds.test.ts` fail (8 and 2 bookings); all four `TSCH2-KS5 calls at once` of `booking-callers.test.ts` fail
(5, 4, 5 and 3 bookings). So the calls really run as transactions at once on separate connections, and only the lock
makes them one. `a repeated commandId … at once` passes without the lock: the unique index on the command guards it.

## The six points

1. **The booking callers** (`booking-callers.ts`, `offers.ts`, `liveBooking`, `bookingSeenBy`). Read as a lead, a
   visitor and a user. Offered: `isOffered` matches tenant, kind, key, the slot id as offered and the expiry, then
   `bookSlot` searches again. Cancel: a lead or visitor reaches only `callerBookings` (holds of their kind and key);
   an unknown id and another's give the same `schedule_nothing_to_cancel`. A user: `reachOf` is the one place that
   picks a store; their `commandId` is looked up by `created_by` = their id; `cancelBooking` goes through their store.
   The tenant is `caller.db`'s everywhere. The token: only `portalTokenHash` leaves `proofOf`; audit rows and events
   hold the kind and a count. No import of `inbox/` in `schedule/`. The notification's subject (with `bookingId`) is
   not returned by `notifications.list`, only used to render. What an endpoint owes is in `docs/ARCHITECTURE.md`,
   "Booking for a caller", last paragraph (kind and ids from server code, one request context, a feature key and the
   effect `change`, a limit per address), and in the row of `docs/THREAT_MODEL.md`.
   Dropped fields: `finish` judges every create by `savedAsHeld` and releases the hold; `replay` refuses a cancelled
   command whose record was saved without status or times; `cancelBooking` checks the saved status; `bookOffered`
   never answers a cancelled command as booked. A dropped customer field leaves a true booking and no answer names
   the customer. I found no other place in the track where a user's store writes and the result is trusted. Two
   narrow leftovers are TSCH's and are under `For the chain session` (2, 3). No defect to repair here.
2. **The tools' reach.** The tools hold no booking rule: only "a draft gets `offer_times` alone" and which booking
   this turn made. Tenant, conversation, lead, mode, features: from `decideTurn`'s arguments (`ctx.db`,
   `runtime.features`, `claim.aiMode`, `readContext`); `route` is passed to `inboxModelTurn` unchanged. A refused
   reply cancels only `made` (`cancelBookings(caller, { bookingId: made })`); a cancel that throws fails the run, and
   `giveUp` and the commit read `liveMeeting` afresh. `inbox.handoff` stores two ids; `bodyDetail` runs only for a
   reader who may read the conversation and reads the booking through their store. No second model loop:
   `generateText` is only in the three files main had. No defect.
3. **The prompt part.** Without parts `[core, ...parts, ...blocks].join` is the old string and the version has no
   suffix. The part is fixed text; customer words go only into `parsePreference`. Version: names checked by
   `PART_NAME`, sorted, 8 hex per part, the map of hashes keyed by fixed texts; a test holds it under 64 characters.
   `leaksPrompt` reads the core and every part. No defect.
4. **The caller rule and the lock.** `writeHold`: `LOCK`, then `CALLER_BOOKED`, then overlap, day, write, in the
   caller's one transaction. `callerBookings` reads the records through `store.getMany`. The table of TSCH2S07c, row
   by row, for `offerTimes`, `bookOffered`, `cancelBookings`, `liveBooking`: all four go through `ownBookings` →
   `callerBookings`, so they agree; the over meeting is never named and never refuses (its hold follows its record
   under the lock); a second future booking is refused before the lock by the record and under it by the hold. One
   race is left, low, not repaired (`For the chain session` 6). The past meeting moved ahead: judged and reproduced,
   `For the chain session` 1.
5. **Busy spans.** `calendarBusy` is a required member of `scheduleSlots`, `scheduleSearch` and `BookSlotInput`; all
   four callers pass `readCalendarBusy`. Own events: `bookedEvents` selects by `tenant_id` and
   `calendar_event_id is not null`, and `readBusyEvents` leaves an event out only when its id is in that map and it
   lies inside that hold's time, so another tenant's booking in a shared calendar blocks. Stale or refused: F-3730,
   repaired. The replay of a refused command does not search again (`For the chain session` 3).
6. **Reuse.** No second tool runner or model loop (`turnTools(actions, provided.tools)`, `inboxModelTurn`); slot
   search and preference from `@erp/scheduling` (`pickOffers`, `parsePreference`); one booking path (`bookSlot`); no
   booking rule in `inbox/`; the token is the portal's (`newPortalToken`, `isPortalToken`, `portalTokenHash`).
   `schedule/text.ts` repeats the catalog reader each server module has (seven of them): the house pattern, not a
   duplicate in the sense of the brief. No MUST finding.

## For the chain session:

1. **TSCH, `schedule/sweep.ts`: a past meeting moved ahead has no hold, and a member who cannot read it books over
   it.** Reproduced in a scratch case (not kept): after the sweep ran, the hold stayed in the past; a member with a
   role that reads only their own bookings saw the time free in `schedule.slots` and `bookOffered` answered `booked`:
   two confirmed records at one time, one live hold. A visitor (system store) was refused
   `schedule_slot_unavailable`, and a member who reads the record does not see the time. The day limit undercounts
   the same way. Repair: let a hold follow a record that lies in the future also when the hold has ended, or check
   the time in `bookSlot` against the system store's records as well as the holds. Also in `autobuild/FINDINGS.md`
   (`TSCH2-08a-1`).
2. **TSCH, `sweep.ts` rule 2** confirms a `held` hold whose record exists and is not `cancelled`. When `finish`
   (`book.ts`) created a record without its status (a field the user may not write) and its release of the hold then
   failed, the sweep confirms a hold for a record that is no booking. Read in the code, not reproduced; needs a
   failed write at that moment. Repair: confirm only a record that says `held` or `confirmed` at the hold's times.
3. **TSCH, `book.ts` `replay`:** a command the store refused, sent again, takes its first times again without a new
   slot search: not the calendar, the hours or the lead time. Only a user's own command (a lead's or visitor's is
   never reused). Low: a member with the create right could write such a record anyway.
4. **A chosen calendar that was never read blocks nothing.** The frozen cases TSCH2 attack 14, TSCH2-KS3 and
   TSCH2-KS5 offer and book before a first read, so I left it. `choose` starts a read at once and the row shows the
   code of a refusal. To close it those cases must change.
5. **Holds of a booking type the schedule is no longer bound to** still count in `CALLER_BOOKED`, and the sweep reads
   only the bound type: after a rebind a lead with such a hold is refused `schedule_caller_booked` until it ends.
   Blocks more, never less.
6. **`followRecords` moves a hold by the record as it was read before the lock.** If a member moves that record back
   into the future in that moment, the hold goes to the past and the caller can hold two coming bookings; the end
   state is that of item 1 and the same repair heals it. Low: a caller cannot cause the member's edit.

## Deviations:

- F-3730 is repaired for a calendar that was read at least once. "Never read blocks everything" would be the
  stricter reading of "blocks more, never less", but frozen cases depend on the opposite (chain item 4). The busy
  span is added only when the slot search reaches past `busy_until`, not always: the frozen TSCH2-KS4 case "a
  refused sign-in keeps the cache…" compares the whole answer of `readCalendarBusy` right after a read, and a span
  past the search blocks nothing. `readCalendarBusy` reads the settings row for that (one more read when a calendar
  was read).
- Outside "Owns", each a line of the track's own text: one sentence in `docs/ARCHITECTURE.md` ("Busy time in
  slots"), the control of the track's row in `docs/THREAT_MODEL.md`, one line at the end of `docs/DECISIONS.md`; and
  `packages/scheduling/src/text.ts` with its test, which the brief names under "Left over".
- The new case is in `packages/server/test/isolation/schedule.test.ts` as `TSCH2 attack 26`, with its line in the
  header list; no existing case was changed.
- Rule 14: nothing generic was implemented, so no search was made.
- `autobuild/state.json` was already modified when I started; I did not touch it.

## Skipped:

- None. No live check belongs to this step.
