# TSCH2S05a2 · Booking callers: offer, book and cancel for an inbox lead, a website visitor or a signed-in user (TSCH2-KS5)

## Outcome

One server module offers times, books an offered one and cancels, for three kinds of caller, each held to its own rules, with
no dependency on the inbox (`autobuild/SPEC.md` Q37.58, Q37.55; KPI TSCH2-KS5; owner, order 14 of 22 December 2026: "booking
tools callable by website and assistant"). TSCH2S05b gives it to the inbox AI; the website (TWS2) and the assistant (part 46)
call it later. You build **no** endpoint, screen, public procedure, feature key or AI tool, and nothing for another caller.

**Reuse first** (builder rule 15): `scheduleSlots`, `scheduleSearch` (`schedule/slots.ts`); `bookSlot`, `cancelBooking`,
`callerBookings`, `HoldCaller` (`schedule/book.ts`, `holds.ts`, TSCH2S05a); `readCalendarBusy` (TSCH2S04); `scheduleRecords`,
`readScheduleBinding`, `readScheduleSettings`; `parsePreference`, `pickOffers`, `localMoment`, `weekdayOf`, `minutesOf`,
`meetingLabel` of `@erp/scheduling`; `newPortalToken`, `isPortalToken`, `portalTokenHash` (`packages/server/src/portal/session.ts`)
for the visitor's token: the same 32 random bytes and SHA-256. Port only the offer and book rules of the source's
`packages/scheduling/src/server/bookings.ts` that still apply (https://github.com/Abdes77/customer-support, branch
`claude/autobuild`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`; clone at `/tmp/claude-0/s/951955551850/scratchpad/cs/src` or `git clone --depth 1
--branch claude/autobuild https://github.com/Abdes77/customer-support <your scratch dir>/cs`), with header and `THIRD_PARTY.md` row.
At the end of `docs/DECISIONS.md`: `TSCH2S05a2: reuse existing preference.ts, pickOffers, bookSlot and cancelBooking instead of
port of the source's offer and book code in server/bookings.ts` and `TSCH2S05a2: reuse existing portal session token and hash
for a website visitor instead of a second token scheme`.

**The interface** (`packages/server/src/schedule/booking-callers.ts`):

```ts
type BookingCaller =
  | { kind: 'inbox_lead'; db: TenantDb; features: readonly string[]; leadId: string; conversationId: string }
  | { kind: 'website_visitor'; db: TenantDb; features: readonly string[]; visitorToken: string }
  | { kind: 'user'; db: TenantDb; features: readonly string[]; store: RecordStore; actor: Actor };
offerTimes(caller, { count, preference?, from?, days? }, now)   // → { status: 'offered', timeZone, matchedPreference, slots: [{ id, label, startsAt, endsAt }] }
bookOffered(caller, { slotId, customer, title, location?, notes?, commandId? }, now) // → { status: 'booked', repeated, booking }
cancelBookings(caller, { bookingId? }, now)                    // → { status: 'cancelled', bookings }
// or { status: 'refused', code, booking? }; booking = { bookingId, startsAt, endsAt, label }, always the caller's own
newVisitorToken(): string
```

Codes: `schedule_unavailable` (`schedule.core` not in `features`, or not bound), `schedule_no_times`,
`schedule_slot_not_offered`, `schedule_slot_taken`, `schedule_slot_unavailable`, `schedule_day_full`,
`schedule_caller_booked`, `schedule_nothing_to_cancel`. The store's refusals (`ForbiddenError`, `NotFoundError`, a value the
type refuses) are thrown unchanged. The tenant is `caller.db`'s, nowhere else; no input field names a tenant, a lead or a caller.

**Rules per caller:**

| | inbox lead | website visitor | signed-in user |
| --- | --- | --- | --- |
| proof | ids the server read from its own claim | a token `isPortalToken` accepts, else `ForbiddenError`; only its hash is stored | `actor.userId`, else `ForbiddenError` |
| offers kept under | conversation id, 7 days | token hash, 24 hours | user id, 24 hours |
| store, actor | `scheduleRecords`, system | `scheduleRecords`, system | **the user's own store and actor**, never the system store |
| source of the booking | `ai` | `manual`, the hold says `website_visitor` | `manual`, `created_by` the user |
| future bookings | one (lead id) | one (token hash) | no limit |
| cancels | own live future ones | own live future ones | what the user's store lets them read and update (as `schedule.cancel`); `bookingId` required |

- **Offers** (`packages/server/src/schedule/offers.ts`, table `tenant.schedule_offers`): `offerTimes` stores the ids it answers
  under kind and key in one `commitChange` (audit and event `schedule.offer`: kind and count only), which also deletes up to
  200 expired rows of the tenant; nothing is written when all ids are stored with over half their life left (a page loaded
  again writes nothing). `count` 1 to 50 (`pickOffers`, `spread: true`), `preference` at most 200 characters, read in the
  business's zone, `calendarBusy` from `readCalendarBusy`. A lead or visitor with a live booking gets
  `schedule_caller_booked` with it.
- **Book**: the id must be an unexpired offer of the same kind and key, else `schedule_slot_not_offered`, the same answer
  whether it is unknown or another caller's; then `bookSlot`, which checks again that it is free. A lead's or visitor's
  repeated call on the slot it already holds answers that booking with `repeated: true`, also when the lock refused the
  second of two calls at once; another slot is `schedule_caller_booked`. `commandId` is used for a user only (its namespace
  is `created_by`); for the others it is ignored and made with `newId()`, or one system caller could replay another's booking.
  Input bounded by zod: name 1 to 200, title 1 to 200, email 320, phone 40, location 300, notes 2,000.
- **Cancel**: for a lead or visitor `bookingId` only narrows its own bookings (`callerBookings`); another's id and an unknown
  id give the same `schedule_nothing_to_cancel`. Never a manual, Calendly or other caller's booking.
- No answer, audit row, event, log or error holds the token, its hash, a lead id or a caller key.

Tests `packages/server/test/schedule/booking-callers.test.ts`, cases titled `TSCH2-KS5`, on `schedule/support.ts` (`memberOf`),
one tenant pair, an injected clock:
- for each kind (`describe.each`): offer, book, repeat, cancel, book again; a slot not offered; an expired offer; a slot taken
  meanwhile; a calendar-busy slot never offered; feature off and unbound; a page loaded again writes nothing;
- **attacks**: every ordered pair of kinds, and two callers of each kind, on the other's offered slot (refused, nothing
  written); a lead and a visitor on each other's, a member's and a Calendly booking id (nothing changed); the same visitor token and
  the same user in another tenant; a malformed token and the stored hash used as a token; a user without the create right, and
  one whose store cannot read the booking they cancel; a user whose `actor.userId` is null; a `commandId` of another caller's booking;
- 10 calls of one visitor at once on 10 offered slots: one booking; a lead, a visitor and a user at once on one slot: one booking;
- after a visitor's booking one run of `schedule.calendars.sync` against the fake makes one event with the website line, after
  its cancel one delete; needles: the token and its hash in no answer, audit row, outbox payload (both tables of each pair) or
  error, and the hash only in `caller_key`.

No `inbox.*` key is turned on. No screen, no browser test. Flakes and timings: `autobuild/FINDINGS.md` (id `TSCH2-05a2-<n>`) and your report.

## Read

- `autobuild/steps/TSCH2-common.md`; `autobuild/SPEC.md` Q37.55, Q37.58
- `packages/server/src/schedule/holds.ts`, `book.ts`, `slots.ts`, `records.ts` lines 40–110, `calendars/busy.ts`; `packages/server/src/procedures/schedule.ts` lines 155–260 (how a member books and cancels today)
- `packages/server/src/portal/session.ts` lines 15–45; `packages/db/migrations/tenant/3732_*.sql`; `packages/scheduling/src/slots.ts` lines 143–190, `preference.ts` lines 1–40
- `packages/server/test/schedule/support.ts`, `caller-holds.test.ts`; `packages/server/test/connectors/needles.ts`; source `server/bookings.ts` (offer, book, cancel)

## Owns

- `packages/server/src/schedule/booking-callers.ts`, `schedule/offers.ts` (new)
- `packages/server/test/schedule/booking-callers.test.ts` (new), `schedule/support.ts` (additions); `THIRD_PARTY.md` (a row), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/server/src/portal/**`, `inbox/**`, `procedures/**`, `packages/api-contract/**`, `packages/config/**`; the tests of TSCH and of TSCH2S01–S05a; migrations; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`). The gate reads that line and runs the typecheck, lint and check phases and the commands below
- `pnpm test packages/server/test/schedule` passes, the `TSCH2-KS5` cases of `booking-callers.test.ts` for all three kinds among them
- `booking-callers.ts` and `offers.ts` import nothing of `inbox/`; `pnpm check:imports`, `check:no-crm-code`, `check:db-access` pass; both `TSCH2S05a2: reuse existing …` lines are there
- your report has `New test time: <n> s` (vitest JSON reporter; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- The inbox tools (TSCH2S05b); the website's and the assistant's code; their documentation (TSCH2S10); rate limits of a public endpoint (TWS2's); moving a meeting.

## For the reviewer (independent: you did not see the work)

This is a permission boundary. As an attacker, try to book, read or cancel what is not the caller's: by slot id, booking id,
`commandId`, token, kind, tenant and by two calls at once. Check that a user never reaches the system store and no other kind
reaches a user's; that kind and key are always matched together; that refusals are the same for "unknown" and "not yours"; that
the token is never stored, logged or answered. A duplicate of existing code (a second booking path, slot search, token scheme) is
a MUST finding: replace it. Do not read `autobuild/reports/TSCH2S05a2.md` before you have formed your own findings. Write only your review report.

## From the review of TSCH2S01

- For kind `inbox_lead`, `caller_key` is the lead's record id in `schedule_holds` and the conversation's id in `schedule_offers`.
  The two keys are never compared with each other.

## From the build and review of TSCH2S05a

- Two calls of one lead or visitor at once on the same slot: the second can end in `schedule_caller_booked` or, when the first is
  already written, in `schedule_slot_unavailable`. Both answer the caller's own booking with `repeated: true` when it holds that very
  slot.
- `bookSlot` finds a system command by its `commandId` alone and does not compare callers: the rule that the module makes the id
  itself for leads and visitors is what closes this. Keep its attack case.
- When a member cancels only the booking record, `callerBookings` leaves it out at once but the hold stays live until the sweep (every
  10 minutes). Until then the caller gets `schedule_caller_booked` without a `booking`. That is accepted; test it, and never answer a
  cancelled booking as if it were live.
