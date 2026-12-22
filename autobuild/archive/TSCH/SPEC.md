# Spec of track TSCH: scheduling (availability engine, bookings, Calendly)

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M1 to M3, 3, 4, 5, 6, 10); port list and overlaps:
`autobuild/designs/modules-cs.md`. Step ids `TSCHS01` to `TSCHS14`. Migrations: tenant `3720`,
`3721`, platform `3722` (block `3720`–`3729`). Branch `claude/final-build-tsch`. Suggested
priority 4.

Needs, all merged: T00, T02A (jobs), T03 (`commandId`, history), T08A (connectors, the gate). Port
source (rule 15): `packages/scheduling/src/{availability,time.ts,calendly,server/{bookings,facts,
event-text,handlers,jobs}.ts,testing}` of `https://github.com/Abdes77/customer-support`, branch
`claude/autobuild`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`.

Words: *meeting hours* are the weekly intervals a tenant takes meetings in; a *slot* is a free
start time; a *hold* is the machinery of one booking (its time span and calendar ids); a *booking*
is the record people see.

## Where the track starts

- No scheduling code. T10C (merged) has the calendar block and form defaults; T10D (prepared)
  plans CRM meetings as `interaction` records. Bookings here are their own record type, bound by
  key like the inbox's (part 36 D2), so this track needs neither.
- Connectors are HTTPS with fixed hosts and secrets in the box; there is no OAuth (TOAU adds it).

## Requirements

- **Q37.30 Package `@erp/scheduling`.** Pure (no database, no network): `busy.ts`, `rules.ts`,
  `preference.ts`, `slots.ts` (`freeSlots(rules, busy, now, options)`), `time.ts` (IANA zones,
  DST-safe local dates), from `availability/*` and `time.ts`; the source's `availability.test.ts`
  passes, plus DST cases for `Europe/Stockholm` and `America/New_York`.
- **Q37.31 Record type (CRM template).** `templates/crm/objects/schedule_booking.json` (type id
  `0190f200-0000-7000-8000-000000037201`, fields `...0372NN`): `title` (label), `starts_at`,
  `ends_at` (dateTime, indexed), `status` (choice `held`, `confirmed`, `cancelled`; indexed),
  `customer_name`, `customer_email`, `customer_phone`, `location` text, `notes` longText,
  `assignee` user, `source` choice (`manual`, `ai`, `calendly`); rights in `roles.json` as
  `task`'s. The template opens and upgrades without conflict.
- **Q37.32 Tables.** Tenant `3720_schedule_settings.sql`, `3721_schedule_holds.sql`; platform
  `3722_schedule_hook_routes.sql` with `platform_api.schedule_route_claim/_release/_find`, as
  design 3. Protected, Drizzle, row factories, `client-role.extras.json`. (changed by the plan review: 3723, 3724; lock and overlap query in `holds.ts`; `docs/DECISIONS.md`)
- **Q37.33 Binding and settings.** `schedule.settings.bind` (by keys, as part 36 D2),
  `schedule.settings.get`, `.set` (`customize`): meeting hours per weekday, time zone, slot step,
  meeting length, buffers, minimum lead time, days ahead, at most per day (zod, from the source's
  scheduling settings).
- **Q37.34 System store for bookings.** `packages/server/src/schedule/records.ts` is the only
  file of the module building a system store, for the bound type only; added to
  `system-importers.allow.json` and permissions.md §6.1 with a record line and an independent
  review.
- **Q37.35 Slots and booking.** `schedule.slots({ from?, days? })` → free slots from the settings
  and the busy spans (confirmed and held bookings of the bound type, read through the store);
  `schedule.book({ slotId, customer, title, commandId })` re-checks the slot inside the change that
  writes the hold (a unique range per tenant through an exclusion constraint on
  `schedule_holds (tenant_id, tstzrange(starts_at, ends_at)) where state <> 'cancelled'`), then
  creates the booking record (ids first, `commandId`); `schedule.cancel({ bookingId })`. A member
  books through their own store rights; the AI (TSCH2) through the system store. (changed by the plan review: 3723, 3724; lock and overlap query in `holds.ts`; `docs/DECISIONS.md`)
- **Q37.36 Calendly.** Connector `calendly` (fixed host `api.calendly.com`, secret personal access
  token, operations `event_types`, `scheduling_link`, `webhook_subscribe`); route
  `POST /api/schedule/hooks/calendly` (body 1 MiB, `Calendly-Webhook-Signature` HMAC proved first,
  route found by the subscription's URI, `401`/`204`); invitee created and cancelled events become
  bookings (`source` `calendly`) and holds. Vendor details checked against Calendly's documentation
  when reachable (the source read it on 12 November 2026), otherwise kept and a `HUMAN_TODO` line.
- **Q37.37 Jobs.** `schedule.holds.sweep` (every 10 minutes: holds without a booking after 10
  minutes removed); `schedule.calendly.sync` (daily: the subscription is still there).
- **Q37.38 Procedures.** As above plus `schedule.bookings.upcoming` (members; through the store);
  contract `packages/api-contract/src/contract/schedule.ts`, handlers, `effect`, isolation inputs;
  features `schedule.core`, `schedule.calendly` (off).
- **Q37.39 Isolation and permissions.** Attack cases: Calendly webhook unsigned, signed for
  another tenant's subscription, replayed outside 3 minutes; a booking never written into another
  tenant; a member without create on bookings cannot book; two concurrent books of one slot → one
  hold. `part-37.test.ts` matrix for the booking type.
- **Q37.40 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 3 tenant tables, 1 platform table, 9 procedures, 1 route, 2 jobs (plan review: `schedule_calendly`, `schedule.calendly.connect` and `.disconnect`) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % with the booking type | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3720`–`3724` | `pnpm kpi:k4 --gate` |
| KS1 slots | the source's availability cases and the DST cases: 0 differences | `pnpm test packages/scheduling` |
| KS2 double booking | 100 concurrent books of 10 slots: 10 bookings, 0 overlaps | `pnpm test packages/server/test/schedule/book.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

With `schedule.core`: a tenant sets meeting hours; members and (later) the AI book meetings into
free slots; bookings are records seen in the generic record screens and the existing calendar
block. With `schedule.calendly`, Calendly bookings arrive as bookings. No new screen.

## Frozen clauses changed

`docs/contracts/permissions.md` §6.1 gains `packages/server/src/schedule/records.ts` (record line,
independent review).

## Out of scope

Google and Microsoft calendars and the AI tools (TSCH2), resources and rooms, payments for
bookings, reminders by SMS. Every screen.

## Decisions taken by default

- One schedule per tenant (no per-member calendars yet; `assignee` is informational).
- Slots are computed on request, never stored.

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TSCH | TSCHS10 | Scheduling settings: meeting hours by weekday, zone, lengths, buffers, limits; Calendly connection | `schedule.settings.*`, `connections.*` |
| TSCH | TSCHS10 | Book a meeting: free slots by day, pick one, customer details | `schedule.slots`, `schedule.book` |
| TSCH | TSCHS10 | Upcoming bookings with cancel | `schedule.bookings.upcoming`, `schedule.cancel` |

## Step outline

Brought in line with `autobuild/plan.json` after the plan review of 17 December 2026 (decisions in
`docs/DECISIONS.md`, lines starting `- TSCH (plan`).

| Step | Title | Kind | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- |
| TSCHS01 | Package @erp/scheduling: availability engine and zone-safe time, ported, with DST cases (KS1) | build | opus, medium | opus, medium | Q37.30, Q37.40 |
| TSCHS02 | Record type schedule_booking in the CRM template and its role rights | build | sonnet, medium | opus, medium | Q37.31 |
| TSCHS03a | Tenant tables 3720 settings, 3721 holds, 3723 call source, 3724 Calendly state | build | opus, high | opus, high, independent (Fable owed) | Q37.32 |
| TSCHS03b | Platform route table 3722 with the schedule_route_* definer functions | build | opus, high | opus, high, independent (Fable owed) | Q37.32 |
| TSCHS04a | Binding by keys shared with the inbox, the schedule system store, its frozen clause, feature keys | build | opus, high | opus, high, independent (Fable owed) | Q37.33, Q37.34 |
| TSCHS04b | Schedule settings: the zod schema, read and set with version | build | sonnet, high | opus, medium | Q37.33 |
| TSCHS05 | Slots and booking: holds.ts lock and re-check, slots.ts, book.ts, the walking skeleton, KS2 | build | opus, high | opus, high | Q37.35 |
| TSCHS06 | Calendly connector, the call source schedule, the clean list of callConnector | build | sonnet, high | opus, high | Q37.36 |
| TSCHS07a | Calendly connect and disconnect: route claim, signing key, subscription | build | opus, high | opus, high, independent (Fable owed) | Q37.36 |
| TSCHS07b | Calendly webhook route and invitee events to bookings | build | opus, high | opus, high, independent (Fable owed) | Q37.36 |
| TSCHS08 | Jobs: schedule.holds.sweep and schedule.calendly.sync with their isolation entries | build | sonnet, high | opus, high | Q37.37 |
| TSCHS09 | Procedures: contract schedule.ts, handlers, effect, isolation inputs | build | opus, high | opus, high, independent (Fable owed) | Q37.33, Q37.35, Q37.38 |
| TSCHS10 | Screens recorded in UI_DEFERRED.md | docs | haiku, low | — | Q37.40 |
| TSCHS11 | Hardening: the attack cases of Q37.39 and the part-37 permission matrix | harden | opus, high | — | Q37.39 |
| TSCHS12 | Independent review of the whole track: route, signature, system store, slot race, role rights | harden | opus, high | opus, high, independent (Fable owed) | Q37.31, Q37.34, Q37.36, Q37.39 |
| TSCHS13 | Acceptance: accept:run of the track, K1-K7, KS1, KS2, no browser test, no screen | accept | sonnet, medium | — | all |
| TSCHS14 | Documents: architecture, how-to, runbook, human to-do, build report, THIRD_PARTY complete | accept | sonnet, medium | opus, medium | Q37.40 |

Order (`depends_on` in the plan): TSCHS01 first; TSCHS02 first; TSCHS03a first; TSCHS03b after TSCHS03a; TSCHS04a after TSCHS02, TSCHS03a; TSCHS04b after TSCHS04a; TSCHS05 after TSCHS01, TSCHS04b; TSCHS06 after TSCHS03a, TSCHS04a; TSCHS07a after TSCHS03b, TSCHS05, TSCHS06; TSCHS07b after TSCHS07a; TSCHS08 after TSCHS05, TSCHS07b; TSCHS09 after TSCHS04b, TSCHS05, TSCHS07a, TSCHS08; TSCHS10 after TSCHS09; TSCHS11 after TSCHS08, TSCHS09; TSCHS12 after TSCHS11; TSCHS13 after TSCHS12; TSCHS14 after TSCHS13.
