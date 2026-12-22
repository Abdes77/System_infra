# TSCH2S02 · Connector google_calendar, pure Google code in @erp/scheduling, the provider layer (exemplar)

## Outcome

A tenant can hold a Google Calendar connection that signs in with OAuth through TOAU, and server code can list its
calendars, read busy times, create an event for a booking and delete it, every call through `callConnector` and the
outgoing-call gate (source `schedule`). TSCH2S03 (Microsoft) copies this step, so the shapes below are the contract
(`autobuild/SPEC.md` Q37.50; design `docs/design/part-37.md` M1, M2).

**Reuse first** (owner, 15 December 2026; builder rule 15). Extend: the connector registry and `defineConnector` with its
`oauth` member (`packages/server/src/connectors/registry.ts`; `docs/HOWTO.md` "Add a connector with OAuth"); the
sign-in, token storage and refresh before each call (`connectors/oauth/*`, `callConnector` in `connectors/call.ts`); the
call source `schedule`; `connectors/types/index.ts`; the Calendly connector as the model of a fixed-host connector
(`connectors/types/calendly.ts`); `CalendarEvent` and `busyIntervals` of `@erp/scheduling` (`packages/scheduling/src/busy.ts`).
Do **not** port the source's `oauth.ts`, the token code of `server/connections.ts` or its `http.ts`. Add at the end of
`docs/DECISIONS.md`: `TSCH2S02: reuse existing ConnectorDef.oauth, startOAuthFlow and the token refresh of callConnector
(TOAU) instead of port of the source's oauth.ts and the token code of server/connections.ts` and `TSCH2S02: reuse existing
gate and callConnector instead of port of the source's http.ts`.

**Port source** (builder rule 15): https://github.com/Abdes77/customer-support, branch `claude/autobuild`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`: `packages/scheduling/src/calendars/google.ts`, `calendars/types.ts`, the Google
cases of `src/providers.test.ts`, the Google part of `src/testing/fakes.ts` (as data). Clone at
`/tmp/claude-0/s/951955551850/scratchpad/cs/src`, or `git clone --depth 1 --branch claude/autobuild
https://github.com/Abdes77/customer-support <your scratch dir>/cs` and check the commit. Header and `THIRD_PARTY.md` row
(source URL and branch, commit, licence "owner's own code", changes) per ported file, as the `packages/scheduling` rows.

**Builder rule 14**: one short search (installed packages, then npm) for a maintained MIT/Apache-2.0/BSD/ISC Google
Calendar client that could run as `callConnector` operations (one making its own HTTP calls cannot); nothing from n8n;
write what you searched in the report. Check the shapes against Google's public documentation (Calendar API v3
`events.list`, `insert`, `get`, `delete`, `calendarList.list`; OAuth 2.0 for web server apps) once if reachable; if not, keep
the source's details and say so in a sub-line of the `docs/HUMAN_TODO.md` item of part 6. No live call with real keys in the build.

What to build:

1. **Pure code in `@erp/scheduling`** (part 37 M1: no database, no network): `packages/scheduling/src/calendars/google.ts`
   with the ported `normalizeGoogleEvent` (status rules: transparent, working location and declined are free; tentative;
   all-day) and `googleEventId(bookingId)` (the client-chosen event id), exported from the package index; fast unit tests
   in `packages/scheduling/test/calendars-google.test.ts` from the source's cases.
2. Feature key `schedule.calendars` in `packages/config/src/features.ts` ("Google or Microsoft calendar for meeting
   scheduling: busy times and booked meetings in the calendar; off unless granted"; `docs/HOWTO.md` "Add a feature key"),
   right after `schedule.calendly`, and the same place in the key list (and the title) of the case "feature keys" in
   `packages/api-contract/test/contract.test.ts` (about line 252). The test plans already leave out every `schedule.*` key.
3. `packages/server/src/connectors/types/google-calendar.ts`: `defineConnector({ key: 'google_calendar', feature:
   'schedule.calendars', hosts: { fixed: ['www.googleapis.com', 'oauth2.googleapis.com', 'accounts.google.com'] },
   secrets: [], oauth: { flow: 'code', authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl:
   'https://oauth2.googleapis.com/token', revokeUrl: 'https://oauth2.googleapis.com/revoke', scopes: [the calendar.readonly
   and calendar.events scope URLs], clientIdEnv: 'OAUTH_GOOGLE_CLIENT_ID', clientSecretEnv: 'OAUTH_GOOGLE_CLIENT_SECRET',
   extraParams: { access_type: 'offline', prompt: 'consent' } }, … })`. `accounts.google.com` is a fixed host only because
   `defineConnector` requires the authorize URL's host there (the gate never calls it; this corrects the spec's host list).
   The two variables are the connector's own, not the `GOOGLE_CLIENT_ID` pair of the member sign-in (T05); without them the
   app starts as before and `startOAuthFlow` refuses with `oauth_not_configured`.
   Registered in `connectors/types/index.ts`. Every operation sends `Bearer {{secret:oauthAccessToken}}` and takes no host,
   path or header from input. **Input bounds**: a calendar id is at most 500 characters and becomes exactly one
   `encodeURIComponent` path segment on the fixed host (`/`, `..`, `?`, `#`, `%2F` stay inside it); a page token is at most
   2,048 characters and goes only into `URLSearchParams` (never concatenated); anything else is `ConnectorInputError`.
   - `list_calendars` → `{ calendars: [{ id, name, primary, canWrite, timeZone }] }` (`calendarList`, `minAccessRole=reader`);
   - `free_busy` `{ calendarId, timeMin, timeMax, pageToken? }` → `{ events: [{ event: CalendarEvent, own: boolean }],
     nextPageToken }`: `events.list` with `singleEvents=true` and the source's `fields` plus `id`; named as the spec says,
     it reads `events.list` because Google's freeBusy cannot tell tentative or all-day events (the source's reason). `own`
     is true for an event whose id starts with the `googleEventId` prefix. `read` keeps times, status and `own` only;
   - `create_event` `{ calendarId, bookingId, title, description, location?, start, end, timeZone }` → `{ id }` with the id
     `googleEventId(bookingId)`, `extendedProperties.private` naming the booking, `sendUpdates=none`, no attendees;
   - `get_event` `{ calendarId, eventId }` → `{ id, status }`; `delete_event` `{ calendarId, eventId }` → `{}`.
   Labels in `packages/server/src/connectors/locales/en.json` and `packages/i18n/locales/en.json`, then run
   `pnpm i18n:test-language` to regenerate the test language; never edit `packages/i18n/locales/ar-XB.json` by hand.
4. **The provider layer** `packages/server/src/schedule/calendars/provider.ts` (the ported interface of `calendars/types.ts`):
   `CalendarProvider { key, listCalendars, busyEvents, createEvent, deleteEvent }` over `calendarCall(db, actor, {
   connectionId, features })` (a bound `callConnector`, source `schedule`), `CalendarCallError { code, transient }`,
   `calendarProvider(key)`. `busyEvents` follows `nextPageToken` up to 20 pages and **leaves out the platform's own events**
   (`own`): the hold already blocks that time, and an event left behind by a restore or a change of calendar must not block
   it twice. `createEvent` is repeat-safe: on `http_409` it reads the event with `get_event` and answers its id, unless that
   event is `cancelled` (then `schedule_calendar_event_deleted`, not transient). `deleteEvent` treats 404 and 410 as done.
   The Google provider is `packages/server/src/schedule/calendars/google.ts`.
5. **The fake** `packages/server/test/schedule/calendar-fake.ts` (TSCH2S03 adds Microsoft): a local server behind the real
   gate through `setEgressForTests` with `resolve` of `www.googleapis.com` (as `startCalendlyFake` in
   `calendly-support.ts`): events per calendar, 409 on a repeated id, pages, every request recorded, events carrying titles
   and attendee addresses. Tokens are put in with TOAU's `storeTokens`, as `connectors/oauth-store.test.ts` does.
6. **Live check, run by the owner only**: `packages/server/test/live/schedule-google.live.test.ts` (as
   `schedule-calendly.live.test.ts`), read only, with `GOOGLE_CALENDAR_LIVE_TOKEN`; without it, it prints `live
   schedule-google: skipped, GOOGLE_CALENDAR_LIVE_TOKEN is not set`. `.env.example`: `GOOGLE_CALENDAR_LIVE_TOKEN=` and the
   commented `OAUTH_GOOGLE_CLIENT_ID`, `OAUTH_GOOGLE_CLIENT_SECRET` (in the block "OAuth sign-in of connectors").
   `docs/HUMAN_TODO.md`, one item `12.TSCH2-1 (from TSCH2S02, track TSCH2)` in section 12: the OAuth app at Google
   (Calendar API, two scopes, redirect `https://app.<APP_DOMAIN>/api/connections/oauth/callback`), the two variables,
   `GOOGLE_CALENDAR_LIVE_TOKEN=… pnpm test:live schedule-google`.

Tests `packages/server/test/schedule/google-calendar.test.ts` (one fake per file): calendars mapped; two pages; own events
left out; no title or address in any answer, error or call record; the request names only the needed fields; a repeat
create answers the same id with one event at the fake; a cancelled existing event is refused; delete of a missing event is
done; the token only in the `authorization` header (`connectors/needles.ts`); 401 not transient, 503 transient. **Negative
cases at the call boundary**: calendar ids with `/`, `..`, `?`, `#`, `%2F` reach the fake as one encoded segment on the fixed
host; 501 characters refused; a page token of 2,049 characters refused and one with `&x=` encoded, not a new parameter.

No screen, no browser test. Flakes and timings near a limit: a line in `autobuild/FINDINGS.md` (id `TSCH2-02-<n>`) and your report.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `docs/HOWTO.md` "Add a connector", "Add a connector with OAuth", "Add a feature key"
- `packages/server/src/connectors/registry.ts` lines 1–130 and 200–290; `connectors/types/calendly.ts` lines 1–140; `connectors/types/index.ts`
- `packages/server/src/connectors/call.ts` lines 40–95 and 375–420; `connectors/oauth/store.ts` lines 160–200
- `packages/server/test/schedule/calendly-support.ts` lines 80–180; `packages/server/test/live/schedule-calendly.live.test.ts`; `packages/scheduling/src/busy.ts`, `index.ts`; source `calendars/google.ts`, `types.ts`

## Owns

- `packages/scheduling/src/calendars/google.ts`, `packages/scheduling/src/index.ts` (exports), `packages/scheduling/test/calendars-google.test.ts` (new)
- `packages/server/src/connectors/types/google-calendar.ts` (new), `connectors/types/index.ts` (one line), `connectors/locales/en.json`, `packages/i18n/locales/en.json` (additions) and what `pnpm i18n:test-language` writes
- `packages/server/src/schedule/calendars/provider.ts`, `calendars/google.ts` (new); `packages/config/src/features.ts` (one entry) and `packages/api-contract/test/contract.test.ts` (the key in the list of the case "feature keys", nothing else)
- `packages/server/test/schedule/google-calendar.test.ts`, `calendar-fake.ts`, `packages/server/test/live/schedule-google.live.test.ts` (new)
- `.env.example`, `THIRD_PARTY.md` (rows), `docs/HUMAN_TODO.md` (one item), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/egress/**`; TOAU's code and tests except to fix a bug you prove with a test; TSCH's tests (`packages/scheduling/test/{availability,dst}.test.ts` included); `ar-XB.json` by hand; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/schedule/google-calendar.test.ts packages/scheduling/test/calendars-google.test.ts packages/server/test/connectors packages/api-contract/test/contract.test.ts` passes
- `node tools/checks/egress-only.mjs`, `feature-keys.mjs`, `env-example.mjs`, `pnpm check:licences`, `check:no-crm-code` and `check:imports` pass; `pnpm test:live schedule-google` without the token prints the skip line
- `docs/DECISIONS.md` has both `TSCH2S02: reuse existing …` lines; `THIRD_PARTY.md` a row per ported file
- your report has `New test time: <n> s` (vitest JSON reporter, files you added; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- Microsoft (TSCH2S03); the sync job (TSCH2S04); the procedures (TSCH2S06).

## For the reviewer (independent: you did not see the work)

This decides the OAuth scopes and where the token goes. Check the operations against the source and Google's documented
shapes; that no input reaches a host, path, query or header unchecked (try the negative cases); that no event text is kept
anywhere; that writes are repeat-safe and own events are left out; that the token is only a placeholder; that the tests run
through the real gate. A duplicate of existing code (a second OAuth flow, token store or refresh beside TOAU's, an HTTP
client beside the gate, an event type beside `CalendarEvent`) is a MUST finding: replace it with the existing code. Do not
read `autobuild/reports/TSCH2S02.md` before you have formed your own findings. Write only your review report: TSCH2S08b
records this review's row in `autobuild/FABLE_OWED.md`.
