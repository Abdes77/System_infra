# Spec of track TSCH2: booking from the inbox AI, and Google and Microsoft calendars

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M2, M4, 3, 4, 5); port list and overlaps:
`autobuild/designs/modules-cs.md`. Step ids `TSCH2S01` to `TSCH2S10`. Migration: tenant `3730`
(block `3730`–`3739`). Branch `claude/final-build-tsch2`. Suggested priority 4.

Needs: TSCH (slots, booking, holds), TINB3 (the inbox engine and its tool hook), TOAU (OAuth for
connectors). None is merged today. Port source (rule 15): `packages/scheduling/src/calendars/*`,
`server/connections.ts`, the scheduling tools of `packages/ai/src/tools/definitions.ts` and
`engine/tools.ts` (`offer_times`, `book_meeting`, `cancel_meeting`), commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`.

## Requirements

- **Q37.50 Calendar connectors.** `google_calendar` (hosts `www.googleapis.com`,
  `oauth2.googleapis.com`) and `microsoft_calendar` (`graph.microsoft.com`,
  `login.microsoftonline.com`) through TOAU's `oauth` member; operations `free_busy`,
  `create_event`, `delete_event`, `list_calendars`; from `calendars/{google,microsoft,types}.ts`;
  every write repeat-safe by the booking id (the source's rule). Vendor details checked against the
  vendors' documentation when reachable; otherwise kept and a `HUMAN_TODO` line.
- **Q37.51 Table.** Tenant `3730_schedule_calendars.sql` as design 3; protected, Drizzle, row
  factory, `client-role.extras.json`.
- **Q37.52 Busy from calendars.** Job `schedule.calendars.sync` (every 5 minutes per connected
  calendar; slice of 14 days) fills `busy_cache`; `schedule.slots` adds those spans; a booking
  creates the calendar event and stores its id on the hold; a cancel deletes it.
- **Q37.53 AI tools.** In the inbox engine (TINB3): `offer_times` (a few slots by the customer's
  preference, `preference.ts`), `book_meeting({ slotId })` (books through the system store with
  `source` `ai` and the lead's details from the conversation; the slot re-checked), and
  `cancel_meeting` (only a booking made in the same lead's conversations). The tools exist only
  when `schedule.core` and `inbox.ai.reply` are on.
- **Q37.54 Procedures.** `schedule.calendars.list`, `.connect` (starts TOAU's flow), `.disconnect`,
  `.choose` (`customize`); feature `schedule.calendars` (off).
- **Q37.55 Isolation.** The AI books only in its tenant and cancels only its lead's bookings; a
  calendar connection of tenant A is never read for B; tokens are never returned.
- **Q37.56 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 1 table, 4 procedures, 1 job | `pnpm kpi:k1 --gate` |
| K4 upgrade | passes with `3730` | `pnpm kpi:k4 --gate` |
| KS3 AI booking | scripted conversations: the booked slot is always one offered and free; 0 double bookings | `pnpm test packages/server/test/schedule/ai-tools.test.ts` |
| KS4 calendars | fake Google and Microsoft: busy spans honoured; event created and deleted once each | `pnpm test packages/server/test/schedule/calendars.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

The inbox AI offers times and books meetings; bookings respect the tenant's Google or Microsoft
calendar and appear in it. No new screen.

## Frozen clauses changed

None.

## Out of scope

Calendars per member, rooms, Apple calendars (no public API), every screen.

## Decisions taken by default

- One connected calendar per tenant; its busy time counts for every slot.
- The AI never books outside the offered slots and never more than one future booking per lead.

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TSCH2 | TSCH2S06 | Connect Google or Microsoft calendar, choose the calendar, disconnect | `schedule.calendars.*` |
| TSCH2 | TSCH2S06 | In the lead view: meetings the AI booked, with cancel | `schedule.bookings.upcoming`, `schedule.cancel` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSCH2S01 | Table | build | Tenant `3730`; Drizzle; row factory. Proven by `pnpm db:migrate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | Q37.51 |
| TSCH2S02 | Google connector | build | `connectors/types/google-calendar.ts` ported; fakes; tests. Proven by the tests | opus, high | opus, medium | Q37.50 |
| TSCH2S03 | Microsoft connector | build | `connectors/types/microsoft-calendar.ts` ported; fakes; tests. Proven by the tests | opus, high | opus, medium | Q37.50 |
| TSCH2S04 | Busy sync and events | build | Job `schedule.calendars.sync`; booking and cancel write events; `calendars.test.ts` (KS4); isolation-jobs entry. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | opus, medium | Q37.52 |
| TSCH2S05 | AI tools | build | The three tools in the inbox engine; `ai-tools.test.ts` (KS3). Proven by the test | opus, high | opus, high, independent (isolation; Fable owed) | Q37.53 |
| TSCH2S06 | Procedures | build | `schedule.calendars.*`; feature; `effect`; isolation inputs; tests. Proven by the test, `pnpm kpi:k1 --gate` | opus, medium | opus, high, independent (permissions; Fable owed) | Q37.54 |
| TSCH2S07 | Hardening | harden | Attack cases of Q37.55. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, medium | Q37.55 |
| TSCH2S08 | Independent review | review | An agent on `opus` at `high` that saw none of the work: the AI tools' reach, tokens, calendar writes; findings; `FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TSCH2S08` | opus, high | — | Q37.55 |
| TSCH2S09 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; KS3, KS4; `e2e` untouched | opus, medium | opus, medium | all |
| TSCH2S10 | Documents | docs | `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/HUMAN_TODO.md` (Google and Microsoft OAuth apps, live checks), `autobuild/UI_DEFERRED.md` rows, `THIRD_PARTY.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q37.56 |

Order: TSCH2S01; TSCH2S02 and TSCH2S03 (may run at the same time); TSCH2S04; TSCH2S05; TSCH2S06;
TSCH2S07 to TSCH2S10 last.
