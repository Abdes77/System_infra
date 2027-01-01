# TSCH2S10 · Documents: what TSCH2 built and how to run it

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

The documents describe what TSCH2 built, as added sections and lines only (`autobuild/CHAIN.md` rule 4; `autobuild/SPEC.md`
Q37.56, Q37.58). Where TSCH2S09b's report is missing or BLOCKED, write the readings it lacks as "not run" (or the failing reading
as it stands); never invent one.

- `docs/ARCHITECTURE.md`: complete the section `## Booking from the inbox AI and connected calendars (track TSCH2)` by **adding**
  lines (no line removed): the restore lock (`lockBeforeSwap`, why), the repairs of TSCH2S07a–S08b, the KPI readings of TSCH2S09b,
  what is not built (moving a meeting, reminders, rooms, per-member calendars, automatic cleanup of left-behind events, screens).
- `docs/HOWTO.md`: `## Connect a Google or Microsoft calendar`: the feature keys (`schedule.core`, `schedule.calendars`,
  `connectors.core`, `connectors.oauth`, all off), the grants (`customize`, and `config.edit.workflows` for `connect`), the
  `OAUTH_GOOGLE_*` and `OAUTH_MICROSOFT_*` variables (optional: without them the app runs and the sign-in answers
  `oauth_not_configured`; not the variables of the member sign-in) and the redirect URL, `connections.create`,
  `schedule.calendars.connect` → the vendor URL, `list` and `choose` (the busy time is read at once), `disconnect` (events stay in
  the calendar). One sentence on adding a tool provider (`packages/server/src/inbox/ai/tools/providers.ts`) in or beside `##
  Switch on AI replies for a channel`. A row per live check (`pnpm test:live schedule-google`, `schedule-microsoft`) where the
  HOWTO lists commands, marked as the owner's.
- `docs/HOWTO.md`: `## Book for a caller: website, assistant, inbox`, how TWS2 and the assistant (part 46) call
  `packages/server/src/schedule/booking-callers.ts`: the four functions for a caller (`offerTimes`, `bookOffered`,
  `cancelBookings`, and `liveBooking` to read the one live booking; `bookingSeenBy` is not for a caller but for showing a booking
  to a member through their own store), a short example per kind, the codes, the rules per caller (a table), when a caller's
  booking is live (by its record, TSCH2S07c), where offers and identity are kept. What the code over it owes, each a sentence: the
  kind and the ids are written by server code, never copied from a request body or a model's input; `db`, `features`, `store` and
  `actor` come from one request context; the calling procedure has its own feature key and the effect `change` (an offer writes
  too, and the read-only billing stage must refuse it). **Website**: the token is made by `newVisitorToken()`, lives only in a
  host-only `HttpOnly` `Secure` `SameSite=Lax` cookie, never in a URL, a log, a page or the visit tracking (whoever holds it can
  cancel the booking), and is not the tracking id; one person can make many tokens, so the endpoint must limit calls per address
  in the database, not only in memory, and refuse bots, or a stranger can fill the calendar; the title is the server's; the
  website chat's AI is an inbox lead, not a visitor. **Assistant**: caller `user` with the user's own context, so it can do what
  `schedule.book` and `schedule.cancel` let that user do and no more; it asks before `bookOffered` and `cancelBookings` as before
  every change (owner, 22 December 2026: by default it shows what it is about to change and waits for the user's yes), passes one
  `commandId` per confirmed action, and text in a file or record is never an instruction.
- `docs/RUNBOOK.md`, four headings:
  - `## Scheduling: a connected calendar stops syncing`: `error_code`, `synced_at` of `tenant.schedule_calendars`,
    `connections.oauth.status`, reconnect with `schedule.calendars.connect`; and, if building the index of `3733` is cut off, drop
    the invalid index before running the migration again (`if not exists` skips it and records the file as applied);
  - `## Scheduling: a booking's event was not written`: `calendar_error_code` of the hold, what each code means, clearing it so
    that the job tries again;
  - `## Scheduling: calendar events left behind`: an event is left out of the busy time only while its id is on a hold of the
    tenant and it lies inside that hold's times; every other event, the platform's own included, blocks its time until it is
    deleted in the calendar by hand. So: after a tenant restore, the event of a booking that no longer exists; after `choose`,
    `connect` of another calendar or `disconnect`, the events in the old calendar stay and block again when it is chosen again;
  - `## Scheduling: known limits of calendar events`, each with what to do (delete the event by hand): a create whose answer was
    lost and whose booking was cancelled before the retry; a booking whose time changed keeps its event at the old time; events in
    the old calendar as above. Each blocks more time, never less.
- `docs/HUMAN_TODO.md`, added lines only: check that `12.TSCH2-1` (TSCH2S02) and `12.TSCH2-2` (TSCH2S03) are complete (OAuth apps
  with scopes and redirect URL, the four `OAUTH_*` variables, both `pnpm test:live` commands as owner work, whether the vendor
  details were checked against the vendors' documentation, as the reports say). Below `12.TSCH2-2`, what its live check also
  covers: what a second create with the same `transactionId` answers, and one delete in a calendar shared by someone else
  (`/me/events/{id}` may answer 404 there and leave the event). A new item `12.TSCH2-3`: the booking conversation was proven with
  scripted models only; before `inbox.ai.reply` and `schedule.core` go on together for a tenant, run one conversation with the
  real model: ask for a time, pick one in a later message (the model must call `offer_times` again before `book_meeting`), cancel.
- `docs/BUILD_REPORT.md`: `## Final build, track TSCH2`: what was built; what was reused instead of ported (the `TSCH2…: reuse
  existing` lines); the readings of TSCH2S09b (or "not run"); what is not verified (live Google and Microsoft, a real model); the
  independent reviews TSCH2S08a and TSCH2S08b, on which model they ran and what is owed; the restore repair. `node
  tools/checks/report.mjs --extras` fails on main for a reason outside this track (`no row for suite kpi:ai`, recorded by T13E).
  While it does, add under your section one row per suite it names, as `docs/acceptance/suites.json` holds it, e.g. `| kpi:ai |
  \`pnpm kpi:ai --gate\` | pass | recorded by its own track, not run by TSCH2 |`.
- `autobuild/UI_DEFERRED.md`: `### Track TSCH2 (booking from the inbox AI, calendars), added by TSCH2S10`, in the format of track
  TSCH's table there, with the spec's two rows: `| TSCH2 | TSCH2S06 | Connect a Google or Microsoft calendar, choose the calendar,
  disconnect | \`schedule.calendars.list\`, \`schedule.calendars.connect\`, \`schedule.calendars.choose\`,
  \`schedule.calendars.disconnect\`, \`connections.*\` |` and `| TSCH2 | TSCH2S06 | In the lead view: meetings the AI booked, with
  cancel | \`schedule.bookings.upcoming\`, \`schedule.cancel\` |`, plus any screen line the step reports name.
- `THIRD_PARTY.md`: complete, one row per ported file, no empty cell: `packages/scheduling/src/calendars/google.ts`,
  `packages/scheduling/src/calendars/microsoft.ts`, `packages/server/src/connectors/types/google-calendar.ts`,
  `packages/server/src/connectors/types/microsoft-calendar.ts`, the `defang` part of `packages/scheduling/src/text.ts`,
  `packages/server/src/schedule/calendars/provider.ts`, `inbox/ai/tools/schedule.ts`, ported prompt text and test data (compare
  with the files whose header or report says "ported"). No row for `plainLine` (moved, not ported).
- `autobuild/designs/modules-cs.md`, its "Shared files" list (added line): TINB4's lead merge (`inbox.leads.merge`) must repoint
  `tenant.schedule_holds.caller_key` (where `caller_kind` is `inbox_lead`) of the merged lead under the booking lock
  (`writeHold`'s settings row lock), or a merged lead could hold two future bookings. The same line under `For the chain session:`
  in your report.
- **Your report** has the line `Deploy: …` (`autobuild/COORDINATION.md` section 3; the closing copies it): every new variable a
  process needs **to start**, every new start-up check, every migration; `nothing` for a part that has none. Read it from the code
  (`git diff origin/main...HEAD -- .env.example packages/db/migrations packages/*/src apps`), do not assume. Expected: `Deploy: no
  variable needed to start (OAUTH_GOOGLE_*, OAUTH_MICROSOFT_* optional, for the sign-in only); no start-up check; tenant
  migrations 3730 to 3733` and any `373x` TSCH2S08b added. If the track did add a start-up check or a needed variable, start the
  report `STATUS: BLOCKED` and name the line of code.
- **Your report** also has a line `For the closing (orchestrator):` with the owner's order 13: at closing the orchestrator deletes
`autobuild/specs/TSCH2/`, repoints every link to it (name them: `git grep -n 'specs/TSCH2'`) and archives no patches of
`autobuild/failed/`. You do none of it.
- `docs/DECISIONS.md`, lines at its end:
  - every reuse decision has its `TSCH2…: reuse existing <thing> instead of port …` line (the steps wrote theirs; add a missing
    one, and `TSCH2 (plan): reuse existing gate test egress, TOAU's storeTokens and the fake-server pattern instead of port of the
    source's testing/fakes.ts fetch fakes`);
  - the plan's decisions, one line each starting `TSCH2 (plan):`: one calendar per tenant; `free_busy` reads `events.list` and
    `calendarView`; `accounts.google.com` among Google's fixed hosts; event writes by the job (confirm, cancel and
    `schedule.calendars.changed` events, every 300 s), never inside a booking, no attendees; **decided:** `book_meeting` and
    `cancel_meeting` only in auto mode, a draft gets `offer_times` at most; **decided:** a booking of a turn whose guard fails is
    cancelled and the handoff note names it, a cancel stays, and a handover names a booking that is still live; **decided:**
    `schedule_holds.calendar_error_code` (in `3731`): a write that fails for good stores its code and leaves the selection;
    **decided:** `schedule.calendars.connect` keeps `customize` and also requires `config.edit.workflows` and `connectors.oauth`;
    `calendarBusy` a required input; the caller index in a migration of its own (`3733`, `concurrently`); the build gates without
    the full verify (T12G arrangement), finding ids from the migration block (`F-3730`…), KPI ids `TSCH2-KS3` to `TSCH2-KS5`; an
    event is left out of the busy time only by its id on a hold of the tenant and inside that hold's times, left-behind events
    block and are deleted by hand; only title, times and the customer's name, phone and email reach the calendar; the AI cannot
    move a meeting (cancel, then book); offers in `tenant.schedule_offers` and the caller in `schedule_holds.caller_kind` and
    `caller_key` (`3732`, `3731` beside the spec's `3730`), not on the inbox turn; one caller-neutral module for inbox, website
    and assistant (owner, order 14 of 22 December 2026) and its rules per caller; a signed-in user cancels what their own store
    lets them update; tool providers merged in `decideTurn` and the prompt-version rule; the pure calendar code in
    `@erp/scheduling`; live checks are owner work, no live call in the build; the restore lock added as Q37.57 (owner, 18 December
    2026); models by the owner's rule of 22 December 2026: step reviews on Opus at high and final, only TSCH2S08a and TSCH2S08b on
    Fable at high when the week's usage allows, else a row in `autobuild/FABLE_OWED.md`.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/SPEC.md` Q37.56; `autobuild/plan.json` `requirements`; `grep -n 'TSCH2' docs/DECISIONS.md`
- `grep -n -A8 -E '^(Deviations|Skipped|For the chain session|Plan changes needed):' autobuild/reports/TSCH2S*.md`; `autobuild/reports/TSCH2S09b.md` (whole, if it exists)
- `docs/ARCHITECTURE.md` (the TSCH2 section), `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`: their headings (`grep -n '^## '`) and the TSCH sections as the model; `autobuild/UI_DEFERRED.md` lines 298–306; `autobuild/designs/modules-cs.md` "Shared files"

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md`, `autobuild/designs/modules-cs.md`, `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- Code, tests, tools (`packages/**`, `apps/**`, `tools/**`, `templates/**`, `e2e/**`); every frozen file.

## Done when

- `node tools/verify.mjs --only check` and `pnpm test packages/api-contract/test/contract.test.ts` exit 0 (documents only: no full `pnpm verify`
  here; TSCH2S09b ran it on the same code and the closing runs it again)
- your report has the lines `Deploy: …` and `For the closing (orchestrator):`; the headings above exist, `newVisitorToken` in the HOWTO (`grep -q` of each, as the step's checks do); both `test:live` commands are in `docs/HUMAN_TODO.md`; `### Track TSCH2` with `schedule.calendars.connect` in `autobuild/UI_DEFERRED.md`; the four ported calendar files in `THIRD_PARTY.md`; the lead-merge line in `autobuild/designs/modules-cs.md`; at least 10 `TSCH2…reuse existing` and 12 `TSCH2 (plan):` lines in `docs/DECISIONS.md`
- `node tools/checks/report.mjs --extras`, `owner-docs.mjs`, `findings.mjs --report` and `pnpm check:licences` exit 0; `git diff --numstat HEAD` of the edited documents shows 0 deleted lines

## Out of scope

- Any code; the track's pull request (the closing's).

## For the reviewer

Compare each statement with the code: names, numbers, procedures, codes, jobs, hosts, grants and the reuse list must be what the
branch holds. Nothing other tracks wrote may have changed. A duplicate named as new, or a false reuse line, is a MUST finding: correct it.

## Settled after this brief was written: the documents say these too

- **RUNBOOK "stops syncing" and HOWTO "Connect":** a chosen calendar that cannot be read blocks: all times when its first read was refused
  or it is still unread 120 s after it was chosen (F-3732), and every time past `busy_until` once a later read is refused (F-3730).
  Customers then see no free times. What to do: `list` shows `errorCode`; sign in again, choose another calendar, or `disconnect`.
- **HOWTO "Connect":** `connect` on the connection already linked is a renewed sign-in and keeps the chosen calendar; after another
  connection a calendar must be chosen again. The scopes are the narrow ones of F-3731 (read them from the two connector files).
- **RUNBOOK "event was not written":** one failing event does not hold back the others; three in a row end the run (TSCH2-08b-2).
- **BUILD_REPORT, known and not repaired** (each with its line in `autobuild/FINDINGS.md`): the three restore gaps TSCH2S08b judged; the
  hold of a past meeting that a member moved ahead (`TSCH2-08a-1`); `schedule.slots` has no bound on far-off dates. The same lines
  under `For the chain session:` in your report.
- **BUILD_REPORT, acceptance:** two runs; the first was red in one browser test (Connectors page), repaired by TSCH2S09a with main's own
  change; the second is green.
- `autobuild/FINDINGS.md`: add to the line `TSCH2-09-2` that the seven suites were run again and passed (TSCH2S09b).

## For the reviewer: one line outside the documents

`.env.example` line 252 names the old scope `calendar.readonly` for the Google live token. Correct that comment to the scopes the
connector asks for since F-3731, and check that `docs/HUMAN_TODO.md` 12.TSCH2-1 and 12.TSCH2-2 and the live tests say the same. Only
the comment changes.
