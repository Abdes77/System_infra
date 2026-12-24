# TSCH2S04 · Job schedule.calendars.sync: busy cache, calendar busy in slots and booking, events written once (TSCH2-KS4)

## Outcome

A tenant with `schedule.calendars` on and a chosen calendar is never offered or booked a time its Google or Microsoft
calendar shows busy, and every manual or AI booking appears in that calendar once and disappears once when cancelled
(`autobuild/SPEC.md` Q37.52, Q37.55; KPI TSCH2-KS4: fake Google and Microsoft, busy spans honoured, each event created once and
deleted once).

**Reuse first** (builder rule 15). Extend, with these paths: the provider layer of TSCH2S02/S03
(`packages/server/src/schedule/calendars/provider.ts`) for every outside call; `busyIntervals`, `CalendarEvent`, `Interval`
of `@erp/scheduling`; `scheduleSearch`, `scheduleSlots` (`schedule/slots.ts`) and `bookSlot` (`schedule/book.ts`) for the
busy spans (no second slot search); `scheduleRecords` (`schedule/records.ts`) to read a booking for its event; `defineJob`,
`defineSchedule`, `onEvent` and `registerScheduleJobs` (`schedule/jobs.ts`); the hold's `calendar_event_id` and
`calendar_error_code` (TSCH2S01). **No third `plainLine`**: main has one in `packages/server/src/print/email.ts` (exported)
and a private one in `packages/server/src/schedule/calendly-events.ts` (line ~138). Move calendly's into one shared helper
`packages/scheduling/src/text.ts` (`plainLine`, unchanged behaviour, used by `calendly-events.ts` from now on, whose tests
pass unchanged) and port into it only the source's `defang` and angle-bracket replacement (`event-text.ts`) as
`inertLine`, with fast tests in `packages/scheduling/test/text.test.ts`. Do not port the source's live calendar read at
offer time or its booking flow. Add at the end of `docs/DECISIONS.md`: `TSCH2S04: reuse existing scheduleSearch, bookSlot,
busyIntervals and the job registry instead of port of the source's calendar reads and booking flow in server/bookings.ts`
and `TSCH2S04: reuse existing plainLine of calendly-events.ts (moved to @erp/scheduling) instead of port of the source's
event-text.ts plainLine; only defang ported`. Port source: https://github.com/Abdes77/customer-support, branch
`claude/autobuild`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1` (`scheduling/src/server/event-text.ts`); clone at
`/tmp/claude-0/s/951955551850/scratchpad/cs/src` or `git clone --depth 1 --branch claude/autobuild
https://github.com/Abdes77/customer-support <your scratch dir>/cs`; header and `THIRD_PARTY.md` row.

What to build:

1. `packages/server/src/schedule/calendars/busy.ts`: `readCalendarBusy(db, features, now)` → `Interval[]`: empty unless
   `features` has `schedule.calendars` and `tenant.schedule_calendars` has a row with a `calendar_id`; else the spans of
   `busy_cache` ending after `now`, raw (`freeSlots` checks a candidate's buffered span against them), also when
   `error_code` is set (a stale calendar blocks more, never less).
2. **`calendarBusy: readonly Interval[]` becomes a required input** of `scheduleSearch`, `scheduleSlots` and `bookSlot`
   (decided in plan review round 1), so no caller can ignore the calendar by leaving it out; `bookSlot`'s re-check
   (`findSlot`) then refuses a calendar-busy slot with `schedule_slot_unavailable`. `schedule.slots` and `schedule.book`
   (`packages/server/src/procedures/schedule.ts`) pass `await readCalendarBusy(t.db, t.features, now)` (`t` is
   `tenantContext(context)`). They are the only callers in the product: the sweep and the Calendly events call `writeHold`
   and need no change. In TSCH's tests (`slots`, `book`, `sweep`, `calendly-hook`) add
   `calendarBusy: []` to the calls **and change nothing else** (a check fails on a removed `expect`, `it`, `test` or
   `describe` line).
3. `packages/server/src/schedule/calendars/sync.ts`, job `schedule.calendars.sync` (queue `automation`, feature
   `schedule.calendars`), registered in `registerScheduleJobs`: a schedule every 300 seconds and `onEvent` of
   `schedule.confirm`, `schedule.cancel` (written by `changeHold` of `book.ts`) and `schedule.calendars.changed` (TSCH2S06's
   `connect` and `choose` emit it). Features from `platformApi().tenant_runtime(ctx.tenantId)`, as
   `jobs/connections-oauth-refresh.ts`. A run reads the tenant's row (none, or no calendar: nothing to do); no transaction
   is open during an outside call:
   - **Event writes** (every run). Selection, ordered by `created_at`, then `booking_id`, at most 20 per run, `again` when
     more are left: holds of source `manual` or `ai`, `confirmed`, ending after now, without `calendar_event_id` and
     without `calendar_error_code` → `createEvent`; holds `cancelled` with a `calendar_event_id` → `deleteEvent`. The event
     carries **exactly these values**, read through `scheduleRecords`: the booking's `title` as the event title, its
     `starts_at` and `ends_at`, and a description of `customer_name`, `customer_phone`, `customer_email` (each through
     `inertLine`, on its own capped line) plus one catalog line saying who booked, read from the hold: the website (`caller_kind`
     `website_visitor`, TSCH2S01), the AI (source `ai`) or a member; nothing else of the record or the hold (no notes,
     location, unbound field, never `caller_key`). Words from a catalog `packages/server/src/schedule/locales/en.json`
     with a `scheduleText` helper shaped as `inbox/text.ts`. The id is stored with `… set calendar_event_id = $id where …
     and calendar_event_id is null`, whatever the hold's state by then; after a delete, `calendar_event_id = null` where it
     still holds that id (a hold cancelled during its create is cleaned up next run). Calendly holds are never written.
   - **A write that fails for good** (decided in plan review round 1): a non-transient `CalendarCallError` on a hold
     (`schedule_calendar_event_deleted`, a 400 or 404 on create, a refused create) stores its code in
     `calendar_error_code`, so the hold leaves the selection and the batch goes on; a transient one throws (retry); a
     refusal of the connection itself (401, 403, `connector_off`, a refused token refresh) stores `error_code` on the row
     and ends the run.
   - **Busy cache** (scheduled runs and `schedule.calendars.changed` runs): `busyEvents` from now for 14 days in the chosen
     calendar (which events are left out: "Own events" below), `busyIntervals` with the values `scheduleRulesOf` sets
     and the settings' zone, merged, at most 2,000 spans, stored with `busy_from`, `busy_until`, `synced_at`, `error_code`
     null. A refusal keeps the old cache.
   - Each write is a `commitChange` with an audit action (`schedule.calendars.synced`, `schedule.calendars.event`) holding
     ids and codes only.
4. The isolation entry of the job in `packages/server/test/isolation-jobs/schedule.ts` (README of that folder): B and C hold
   a calendar row, holds with event ids and a cache; A's run calls the fake for A only and changes nothing of B or C.

Tests `packages/server/test/schedule/calendars.test.ts`, cases titled `TSCH2-KS4`, once per vendor (`describe.each` over the
fake of TSCH2S02/S03): a busy event 10:00–11:00 and a free one at 14:00 → no offered slot meets 10:00–11:00, 14:00 offered,
`bookSlot` of 10:00 `schedule_slot_unavailable`; the "Own events" cases below; `busy_cache` holds only `start`
and `end`; a confirmed manual booking **and a `source: 'ai'` booking made through `bookSlot`** each get exactly one event
with its id on the hold, a second run makes no call; a cancel gives exactly one delete and clears the id; a Calendly hold
gets none; a value in `notes`, `location` or another field never reaches the fake; 21 holds whose first 20 fail for good
(the fake answers 400): their codes are stored and the 21st gets its event in the next run; the event-deleted path stores
its code; a 401 stores `error_code` and keeps the cache; a 503 throws; with the feature off nothing is used or called.
One tenant and one fake per file, an injected clock, no sleeps.

No screen, no browser test. Flakes and timings near a limit: a line in `autobuild/FINDINGS.md` (id `TSCH2-04-<n>`) and your report.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/SPEC.md` Q37.52; `docs/HOWTO.md` "Add a job", "Add a schedule", "React to an event"
- `packages/server/src/schedule/slots.ts`, `book.ts` lines 1–70 and 225–265, `jobs.ts`, `calendly-sync.ts` lines 1–60 and 110–180, `calendly-events.ts` lines 125–210
- `packages/server/src/schedule/calendars/provider.ts`; `packages/server/test/schedule/calendar-fake.ts`; `packages/server/src/procedures/schedule.ts` lines 150–220
- `packages/server/src/jobs/connections-oauth-refresh.ts` lines 95–130; `packages/server/test/isolation-jobs/README.md`, `schedule.ts`

## Owns

- `packages/server/src/schedule/calendars/busy.ts`, `sync.ts`, `packages/server/src/schedule/locales/en.json` and its text helper (new); `packages/scheduling/src/text.ts`, `packages/scheduling/test/text.test.ts` (new), `packages/scheduling/src/index.ts` (exports)
- `packages/server/src/schedule/slots.ts`, `book.ts`, `jobs.ts`, `calendly-events.ts`, `packages/server/src/procedures/schedule.ts` (the busy input and its wiring, the moved `plainLine`)
- The calls in `packages/server/test/schedule/{slots,book,sweep,calendly-hook}.test.ts` (the added argument only)
- `packages/server/test/schedule/calendars.test.ts` (new), `calendar-fake.ts` (additions), `packages/server/test/isolation-jobs/schedule.ts` (one entry)
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end); measurement output of `pnpm kpi:k1`

## Do not change

- Every frozen file; TSCH's other tests; `packages/server/test/procedures/schedule.test.ts`, `isolation/{jobs,procedures}.test.ts`, `billing-stage/{read-only-display,unclassified}.test.ts`; the tests of TSCH2S01–S03; migrations; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/schedule packages/scheduling/test packages/server/test/procedures/schedule.test.ts packages/server/test/isolation/jobs.test.ts` passes, the `TSCH2-KS4` cases of `calendars.test.ts` among them
- TSCH's four test files differ only by the added argument; `node tools/checks/egress-only.mjs`, `pnpm check:no-crm-code` pass; both `TSCH2S04: reuse existing …` lines are in `docs/DECISIONS.md`
- `pnpm kpi:k1 --gate` passes with `schedule.calendars.sync` covered (run it in the background)
- your report has `New test time: <n> s` (vitest JSON reporter, files you added; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- The callers' module (TSCH2S05a2); the AI tools (TSCH2S05b); the procedures and the `schedule.calendars.changed` event (TSCH2S06); moving events.

## For the reviewer (independent: you did not see the work)

The job reads a tenant's row and calls out with its connection (Q37.55). Check that it reads only the run's tenant; that no
transaction is open during a vendor call; that each event is created once and deleted once across overlapping runs; that a
hold failing for good cannot block the batch; that only the named fields reach the calendar; that refusals keep the cache;
that `calendarBusy` is required and reaches `bookSlot`'s re-check; that TSCH's tests only gained the argument. A duplicate of
existing code (a third `plainLine`, a second slot search or job registry, an outside call beside the provider layer) is a
MUST finding: replace it with the existing code. Do not read `autobuild/reports/TSCH2S04.md` before you have formed your
own findings. Write only your review report.

## Own events (decided by the orchestrator after the reviews of TSCH2S02 and TSCH2S03)

An event is left out of the busy time only when its id is the `calendar_event_id` of a hold of **this tenant** (any state) and its
time lies inside that hold's `starts_at`–`ends_at`. Every other event blocks its time, whatever mark it carries: a guest's copy,
another tenant's booking in a calendar two tenants connected, a copy or a series made from a booked event, an event someone
moved, one left by a tenant restore. It blocks more, never less. Today the providers decide by the id's form (Google) or the
extended property (Microsoft) alone: change `busyEvents` / `readBusyEvents` so that the job's holds decide (at most one query per
run). Event ids are never stored in `busy_cache`.
- Tests, both vendors: this tenant's booked event is not busy; the same event read for a tenant without that hold is busy; a copy
  with the same mark and another id is busy; the booked event moved to another hour is busy there; an unmarked event is busy.
- You may change `google-calendar.test.ts` and `microsoft-calendar.test.ts` **only** where they expect a marked event to be left out
  without a hold (and the added input); no other expectation, no case removed.
- A `TSCH2S04:` line in `docs/DECISIONS.md` with this rule and its consequence: after a restore, an event whose booking is gone blocks
  its time until someone deletes it in the calendar.

## Values and errors (from the same reviews)

- `busy_cache` accepts only `start` and `end` in UTC with `Z` and at most six decimals: store every span from `toISOString()`. The
  database does not refuse an impossible date or an `end` at or before its `start`; your code does, with a test for both.
- An empty title, a title over 1,024 characters and a description over 8,192 are `invalid_input`, not transient: cut the texts to
  the connector's limits before `create_event`, with a test.
- `invalid_answer` and `schedule_calendar_too_many_events` concern the calendar: they never set a hold's `calendar_error_code`.
- Google can answer an exhausted quota with 403, and `callConnector` shows the status only. The run ends as a refused calendar; the
  next scheduled run tries again by itself.
