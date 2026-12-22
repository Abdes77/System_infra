# Spec of track TSCH2: booking from the inbox AI, and Google and Microsoft calendars

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M1, M2, M4, 3, 4, 5); port list and overlaps:
`autobuild/designs/modules-cs.md`. This is the track's copy, brought in line with `autobuild/plan.json` after plan review
round 1 (18 December 2026) and again after the merge of main of 22 December 2026 (`autobuild/PLAN_REVIEW.md`, "Second look"); the prepared spec stays in `autobuild/specs/TSCH2/SPEC.md`. Step ids `TSCH2S01` to `TSCH2S10`
with sub-steps. Migrations: tenant `3730`, `3731`, `3732`, `3733` (block `3730`–`3739`; `3734`–`3739` free for repairs). Branch
`claude/final-build-tsch2`. Suggested priority 4.

Builds on (all merged in main): TSCH (slots, booking, holds, `@erp/scheduling`), TINB3 (the inbox engine and its tool hook
`turnTools(actions, extra)`), TOAU (OAuth for connectors). Reuse before port (owner, 15 December 2026): only what main
lacks is ported. Port source (rule 15): `packages/scheduling/src/calendars/*`, the scheduling tools of
`packages/ai/src/tools/definitions.ts` and `engine/tools.ts` (`offer_times`, `book_meeting`, `cancel_meeting`), the
`defang` of `scheduling/src/server/event-text.ts`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`. The source's
`server/connections.ts`, `oauth.ts` and `http.ts` are not ported: TOAU, `connections.*` and the gate do their work.

## Requirements

- **Q37.50 Calendar connectors.** `google_calendar` (fixed hosts `www.googleapis.com`, `oauth2.googleapis.com`, and
  `accounts.google.com` because the authorize URL's host must be a fixed host) and `microsoft_calendar`
  (`graph.microsoft.com`, `login.microsoftonline.com`) through TOAU's `oauth` member; operations `free_busy` (reads
  `events.list` and `calendarView`: freeBusy cannot tell tentative or all-day events), `create_event`, `get_event`,
  `delete_event`, `list_calendars`; the pure parts ported into `@erp/scheduling` (`calendars/*`), the wiring in the server;
  every write repeat-safe by the booking id; the platform's own events never read back as busy; inputs bounded (one encoded
  path segment, tokens only as query values, no URL from an answer). Vendor details checked against the vendors'
  documentation when reachable; otherwise kept and a `HUMAN_TODO` line. No live call with real keys in the build: the live
  checks are owner work.
- **Q37.51 Tables.** Tenant `3730_schedule_calendars.sql` (one row per tenant: connection, provider, chosen calendar, zone,
  `busy_cache` of spans only, `synced_at`, `error_code`); additive `3731` `schedule_holds.lead_id` and
  `calendar_error_code`; `3732` `inbox_ai_turns.offered_slots`; `3733` the lead index of `schedule_holds`, made
  `concurrently` and so a file of its own (`pnpm check:migrations`); protected, Drizzle, row factory,
  `client-role.extras.json`, restore kind `keep`.
- **Q37.52 Busy from calendars, events in calendars.** Job `schedule.calendars.sync` (every 300 s per tenant with a chosen
  calendar, and on `schedule.confirm`, `schedule.cancel` and `schedule.calendars.changed`): a 14-day slice into
  `busy_cache`; `calendarBusy` a required input of `scheduleSlots`, `scheduleSearch` and `bookSlot`; a confirmed manual or
  AI booking gets its event (title, times, the customer's name, phone and email only) and the event id on its hold; a
  cancel deletes it; each once; a write that fails for good stores its code on the hold and leaves the selection.
- **Q37.53 AI tools.** In the inbox engine (TINB3's hook, AI SDK `tool()`, as a list of named tool providers merged in
  `decideTurn`; no own model loop): `offer_times` (a few slots by the customer's preference, `parsePreference` and
  `pickOffers`), `book_meeting({ slot_id })` (only a slot offered in this conversation, re-checked free, booked through the
  system store with `source` `ai` and the lead's details; at most one future booking per lead, under the booking lock), and
  `cancel_meeting` (only this lead's AI bookings). The tools exist only when `schedule.core` and `inbox.ai.reply` are on and
  the schedule is bound; `book_meeting` and `cancel_meeting` only in `auto` mode; a booking of a turn whose guard fails is
  cancelled again; a prompt part only with the tools, with its own prompt version.
- **Q37.54 Procedures.** `schedule.calendars.list`, `.connect` (`{ connectionId }`; also needs `config.edit.workflows` and
  `connectors.oauth`, as `connections.oauth.start`; answers TOAU's sign-in URL), `.disconnect`, `.choose`
  (`{ calendarId }`); grant `customize`; feature `schedule.calendars` (off); `connect` and `choose` start a sync at once.
- **Q37.55 Isolation.** The AI books only in its tenant and cancels only its lead's bookings; a calendar connection of
  tenant A is never read for B; tokens are never returned, logged or cached; `busy_cache` holds times only; only the named
  booking fields reach the outside calendar.
- **Q37.56 No screen, no browser test; ported, recorded.**
- **Q37.57 Restore lock** (added by the plan; owner, 18 December 2026; TSCH close finding): the tenant-restore swap takes the
  booking lock (the tenant's `schedule_settings` row) before it replaces any row; proven by a test.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; `schedule_calendars`, 4 procedures, 1 job covered | `pnpm kpi:k1 --gate` |
| K2 permissions | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3730`–`3733` | `pnpm kpi:k4 --gate` |
| TSCH2-KS3 AI booking | scripted conversations: the booked slot is always one offered and free; 0 double bookings | `pnpm test packages/server/test/schedule/ai-tools.test.ts` |
| TSCH2-KS4 calendars | fake Google and Microsoft: busy spans honoured; event created and deleted once each | `pnpm test packages/server/test/schedule/calendars.test.ts` |
| Browser suite | 0 new tests, no screen | `git diff --quiet origin/main...HEAD -- e2e` (after unshallowing) |

Gates (T12G arrangement, `autobuild/COORDINATION.md` section 7): a build, integrate or harden step's gate runs the step's own
checks, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and reads the builder's line `Verify: exit 0
in <s> s` from one full run; the full `pnpm verify` stays in TSCH2S09 and at the closing. Nothing the track adds stops a
hosted app from starting when a variable is missing. Ids carry the track (`autobuild/steps/TSCH2-common.md`).

## What changes for people using the app

The inbox AI offers times and books meetings (in auto mode); bookings respect the tenant's Google or Microsoft calendar
and appear in it. No new screen.

## Frozen clauses changed

None.

## Out of scope

Calendars per member, rooms, Apple calendars (no public API), moving a meeting (cancel, then book), reminders, automatic
cleanup of events left behind after a restore or a change of calendar, every screen.

## Decisions taken by default

- One connected calendar per tenant; its busy time counts for every slot.
- The AI never books outside the offered slots and never more than one future booking per lead.
- The decisions of plan review round 1 are in `autobuild/plan.json` and, at the end of the track, in
  `docs/DECISIONS.md` (`TSCH2 (plan):` lines).

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TSCH2 | TSCH2S06 | Connect Google or Microsoft calendar, choose the calendar, disconnect | `schedule.calendars.*` |
| TSCH2 | TSCH2S06 | In the lead view: meetings the AI booked, with cancel | `schedule.bookings.upcoming`, `schedule.cancel` |

## Step outline (from `autobuild/plan.json`)

| Step | Title | Kind | Build | Review | Needs | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSCH2S01 | Tenant 3730 schedule_calendars, 3731 schedule_holds.lead_id and calendar_error_code, 3732 inbox_ai_turns.offered_slots, 3733 the lead index | build | opus, medium | opus, high | — | Q37.51 |
| TSCH2S02 | Connector google_calendar (OAuth through TOAU), pure Google code in @erp/scheduling, the provider layer, feature schedule.calendars, the fake (exemplar) | build | opus, high | opus, high | — | Q37.50 |
| TSCH2S03 | Connector microsoft_calendar, following the Google exemplar | build | sonnet, high | opus, high | TSCH2S02 | Q37.50 |
| TSCH2S04 | Job schedule.calendars.sync: busy cache, calendar busy as a required input of slots and booking, events written once (TSCH2-KS4) | build | opus, high | opus, high | TSCH2S01, TSCH2S02, TSCH2S03 | Q37.52, Q37.55 |
| TSCH2S05a | A lead's bookings: lead_id on the hold, one future booking per lead under the booking lock, leadBookings | build | opus, high | opus, high | TSCH2S01 | Q37.53, Q37.55 |
| TSCH2S05b | AI tools offer_times, book_meeting, cancel_meeting as a named tool provider in the inbox turn; offers kept; auto mode and guard rules (TSCH2-KS3) | build | opus, high | opus, high | TSCH2S04, TSCH2S05a | Q37.53, Q37.55 |
| TSCH2S05c | Booking part of the prompt, the prompt-version rule, and the reply-job run of the tools | build | opus, medium | opus, high | TSCH2S05b | Q37.53 |
| TSCH2S06 | Procedures schedule.calendars.list, connect, choose, disconnect: contract, handlers, effect, isolation inputs, sync at once | build | opus, high | opus, high | TSCH2S01, TSCH2S02, TSCH2S03, TSCH2S04 | Q37.54, Q37.55 |
| TSCH2S06b | Integrate: connect, sync, offer and book, event, cancel, delete end to end; the architecture section; brief corrections | integrate | opus, high | opus, high | TSCH2S05c, TSCH2S06 | Q37.52, Q37.53, Q37.54 |
| TSCH2S07a | Hardening: the attack cases of Q37.55 (TSCH2 attack 1 to 14) | harden | opus, high | opus, high | TSCH2S06b | Q37.55 |
| TSCH2S07b | Restore swap takes the booking lock before it replaces rows (TSCH close finding) | harden | opus, xhigh | opus, high | — | Q37.57 |
| TSCH2S08a | Independent review A: the AI tools' reach, the lead rule and lock, busy spans | harden | opus, high | opus, high | TSCH2S07a, TSCH2S07b | Q37.53, Q37.55 |
| TSCH2S08b | Independent review B: tokens, connectors, calendar writes, procedures, tables, restore lock; FABLE_OWED rows | harden | opus, high | opus, high | TSCH2S08a | Q37.50, Q37.54, Q37.55, Q37.57 |
| TSCH2S09 | Acceptance: one full verify, one accept:run of the track, K1, K2, K4, TSCH2-KS3, TSCH2-KS4, no browser test, no screen | accept | sonnet, medium | opus, high | TSCH2S08b | Q37.50, Q37.51, Q37.52, Q37.53, Q37.54, Q37.55, Q37.56, Q37.57 |
| TSCH2S10 | Documents: architecture, how-to, runbook, human to-do, build report, UI_DEFERRED rows, THIRD_PARTY, reuse and plan lines | accept | sonnet, medium | opus, high | TSCH2S08b | Q37.56 |

Steps run in this order. TSCH2S07b needs nothing of the track; TSCH2S10 runs after TSCH2S09 and writes "not run" for a
reading TSCH2S09 lacks.
