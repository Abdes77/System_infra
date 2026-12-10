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
  design 3. Protected, Drizzle, row factories, `client-role.extras.json`.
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
  books through their own store rights; the AI (TSCH2) through the system store.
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
| K1 isolation | 0 leaks; 2 tenant tables, 1 platform table, 7 procedures, 1 route, 2 jobs | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % with the booking type | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3720`–`3722` | `pnpm kpi:k4 --gate` |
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

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSCHS01 | Package `@erp/scheduling` | build | Ported availability and time; tests with DST cases (KS1). Proven by `pnpm test packages/scheduling`, `pnpm check` | opus, medium | opus, medium | Q37.30 |
| TSCHS02 | Record type | build | `schedule_booking.json`, `roles.json` lines; `crm-template.test.ts` extended. Proven by the test | sonnet, high | opus, medium | Q37.31 |
| TSCHS03 | Tables | build | Tenant `3720`, `3721` (exclusion constraint), platform `3722` with functions; Drizzle; row factories. Proven by `pnpm db:migrate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high, independent (isolation; Fable owed) | Q37.32 |
| TSCHS04 | Binding, settings, system store | build | `schedule/{binding,settings,records}.ts`; permissions.md §6.1 line and record line; tests. Proven by the tests, `node tools/checks/frozen.mjs` | opus, high | opus, high, independent (frozen contract; Fable owed) | Q37.33, Q37.34 |
| TSCHS05 | Slots and booking | build | `schedule/{slots,book}.ts` (from `server/bookings.ts`, `facts.ts`, `event-text.ts`); `book.test.ts` (KS2). Proven by the test | opus, high | opus, high | Q37.35 |
| TSCHS06 | Calendly connector | build | `connectors/types/calendly.ts`; catalog; tests against the test server. Proven by the tests | opus, medium | opus, medium | Q37.36 |
| TSCHS07 | Calendly route and events | build | `routes/schedule-hooks.ts`; signature; route mapping; events to bookings; tests. Proven by the tests | opus, high | opus, high, independent (webhook-to-tenant mapping, signatures; Fable owed) | Q37.36 |
| TSCHS08 | Jobs | build | `schedule.holds.sweep`, `schedule.calendly.sync`; isolation-jobs entries; tests. Proven by the tests, `pnpm kpi:k1 --gate` | sonnet, high | opus, medium | Q37.37 |
| TSCHS09 | Procedures | build | Contract `schedule.ts`, handlers, features, `effect`, isolation inputs; tests. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (permissions; Fable owed) | Q37.38 |
| TSCHS10 | Screens recorded | docs | Rows into `autobuild/UI_DEFERRED.md`. Proven by `pnpm verify` | sonnet, low | — | Q37.40 |
| TSCHS11 | Hardening | harden | Attack cases of Q37.39; `part-37.test.ts`. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, medium | Q37.39 |
| TSCHS12 | Independent review | review | An agent on `opus` at `high` that saw none of the work: the route, the signature, the system store, the slot race; findings; `FABLE_OWED.md` lines. Proven by `node tools/checks/findings.mjs --closed TSCHS12` | opus, high | — | Q37.39 |
| TSCHS13 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; KS1, KS2; `e2e` untouched | opus, medium | opus, medium | all |
| TSCHS14 | Documents | docs | `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Book from code"), `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md` (Calendly live check), `docs/BUILD_REPORT.md`, `THIRD_PARTY.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q37.40 |

Order: TSCHS01, TSCHS02, TSCHS03, TSCHS04, TSCHS05; TSCHS06 after TSCHS03; TSCHS07 after TSCHS06
and TSCHS05; TSCHS08, TSCHS09 in order; TSCHS10 to TSCHS14 last.
