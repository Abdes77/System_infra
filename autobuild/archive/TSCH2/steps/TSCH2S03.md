# TSCH2S03 · Connector microsoft_calendar, following the Google exemplar

## Outcome

A tenant can hold a Microsoft (Outlook) calendar connection, signed in through TOAU, with exactly the provider interface
TSCH2S02 built for Google, so the sync job and the procedures treat both vendors alike (`autobuild/SPEC.md` Q37.50).
Follow TSCH2S02's files: `packages/scheduling/src/calendars/google.ts`, `connectors/types/google-calendar.ts`,
`schedule/calendars/provider.ts`, `calendars/google.ts`, the fake and the tests: same operation names, inputs, outputs,
input bounds, own-event rule and error rules.

**Reuse first** (builder rule 15): the provider layer, `calendarCall`, `CalendarCallError` and the fake of TSCH2S02; TOAU's
`oauth` member and refresh; `CalendarEvent` and `localMoment` of `@erp/scheduling`. Do not port the source's `http.ts` or
OAuth code.

**Port source** (builder rule 15): https://github.com/Abdes77/customer-support, branch `claude/autobuild`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`: `packages/scheduling/src/calendars/microsoft.ts` (`statusOf`, `utcInstant`,
`allDayDate`, `normalizeGraphEvent`, `calendarView`, `transactionId`), the Microsoft cases of `src/providers.test.ts`, the
Microsoft part of `src/testing/fakes.ts`. Clone at `/tmp/claude-0/s/951955551850/scratchpad/cs/src`, or `git clone --depth 1
--branch claude/autobuild https://github.com/Abdes77/customer-support <your scratch dir>/cs` and check the commit. Header and
`THIRD_PARTY.md` row per ported file.

**Builder rule 14**: one short search (installed packages, then npm) for a permissive Graph calendar client that could run
as `callConnector` operations (the official SDKs make their own HTTP calls, so they do not fit); nothing from n8n; say what
you searched. Check the shapes against Microsoft's public Graph documentation (`calendarView`, `POST …/events` with
`transactionId`, `GET` and `DELETE` an event, `/me/calendars`, single-value extended properties; the identity platform's
authorization code flow) once if reachable; if not, keep the source's details and say so in a sub-line of the
`docs/HUMAN_TODO.md` item of part 5. No live
call with real keys in the build.

What to build:

1. **Pure code** `packages/scheduling/src/calendars/microsoft.ts`: the ported `statusOf`, `utcInstant`, `allDayDate`,
   `normalizeGraphEvent` (on `localMoment` of `@erp/scheduling`), exported; fast unit tests
   `packages/scheduling/test/calendars-microsoft.test.ts` from the source's cases (free, `workingElsewhere`, declined,
   tentative, cancelled, all-day at midnight and shifted).
2. `packages/server/src/connectors/types/microsoft-calendar.ts`: `defineConnector({ key: 'microsoft_calendar', feature:
   'schedule.calendars', hosts: { fixed: ['graph.microsoft.com', 'login.microsoftonline.com'] }, secrets: [], oauth: {
   flow: 'code', authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', tokenUrl:
   'https://login.microsoftonline.com/common/oauth2/v2.0/token', scopes: ['offline_access', 'Calendars.ReadWrite',
   'User.Read'], clientIdEnv: 'OAUTH_MICROSOFT_CLIENT_ID', clientSecretEnv: 'OAUTH_MICROSOFT_CLIENT_SECRET', clientAuth:
   'body', extraParams: { prompt: 'select_account' } } })` (no `revokeUrl`: Microsoft has no RFC 7009 endpoint), registered.
   Operations as Google's, with Google's input bounds (one encoded path segment for a calendar id; the id `default` is the
   default calendar path):
   - `list_calendars` → `{ calendars: [{ id, name, primary (isDefaultCalendar), canWrite (canEdit), timeZone: null }] }`;
   - `free_busy` → `{ events: [{ event, own }], nextPageToken }`: `calendarView` with the source's `$select`, times in UTC,
     and `$expand` of the booking's single-value extended property, so `own` is true for an event that carries it. Graph's
     next page is a full `@odata.nextLink`: `read` checks that it is on `graph.microsoft.com` (else the answer is refused
     with `ConnectorInputError`) and returns only its `$skiptoken` value; `build` puts that value back with `URLSearchParams`
     on the fixed host, so no URL from an answer reaches a request and a skip token with `&` or `#` stays one value;
   - `create_event` → `{ id, cancelled }`: `transactionId` = the booking id and a single-value extended property naming the
     booking; no attendees;
   - `get_event` → `{ id, status }` with `status: 'cancelled'` when Graph answers `isCancelled: true`, and `http_404` when it
     is gone; `delete_event` as Google's.
   Labels in `connectors/locales/en.json` and `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; never edit
   `ar-XB.json` by hand.
3. `packages/server/src/schedule/calendars/microsoft.ts`, the Microsoft provider, registered in `calendarProvider`. **Pinned
   repeat rules** (the interface promises one event per booking, as Google's): a repeated `create_event` whose answer is the
   earlier event (same `transactionId`) answers its id; an answer with `isCancelled: true` is `CalendarCallError`
   `schedule_calendar_event_deleted`, not transient, exactly as Google's cancelled event; when Graph answers a new event
   (the earlier one was deleted, so no event exists any more), that new event is the booking's event. `busyEvents` leaves
   out own events, as Google's.
4. Microsoft in `packages/server/test/schedule/calendar-fake.ts` (resolve `graph.microsoft.com`): `@odata.nextLink` paging,
   `transactionId` answering the same event (or a new one after a delete, or one marked cancelled when the test says so),
   the extended property.
5. **Live check, run by the owner only**: `packages/server/test/live/schedule-microsoft.live.test.ts`, read only, with
   `MICROSOFT_CALENDAR_LIVE_TOKEN`; skip line `live schedule-microsoft: skipped, MICROSOFT_CALENDAR_LIVE_TOKEN is not set`.
   `.env.example`: `MICROSOFT_CALENDAR_LIVE_TOKEN=` and commented `OAUTH_MICROSOFT_CLIENT_ID`, `OAUTH_MICROSOFT_CLIENT_SECRET`.
   The variables are the connector's own, not the `MICROSOFT_CLIENT_ID` pair of the member sign-in (T05); without them the app
   starts as before and the sign-in is refused with `oauth_not_configured`.
   `docs/HUMAN_TODO.md`, one item `12.TSCH2-2 (from TSCH2S03, track TSCH2)` in section 12: the app registration in Microsoft Entra (three scopes, redirect
   `https://app.<APP_DOMAIN>/api/connections/oauth/callback`), the two variables, `MICROSOFT_CALENDAR_LIVE_TOKEN=… pnpm
   test:live schedule-microsoft`.

Tests `packages/server/test/schedule/microsoft-calendar.test.ts`, the Google file's cases for Graph: calendars mapped; two
pages through the skip token on the fixed host; own events left out; no title or address kept; the three repeat rules of
item 3; delete of a missing event done; token only in the header; 401 not transient, 503 transient. **Negative cases**: a
`@odata.nextLink` on another host is refused and calls nothing more; a skip token holding `&` or `#` reaches the fake as one
value; Google's calendar-id cases. Keep them fast.

No screen, no browser test. Flakes and timings near a limit: a line in `autobuild/FINDINGS.md` (id `TSCH2-03-<n>`) and your report.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- TSCH2S02's files named above, and `autobuild/reports/TSCH2S02.md` "Deviations"
- Source `calendars/microsoft.ts` and the Microsoft cases of `src/providers.test.ts`

## Owns

- `packages/scheduling/src/calendars/microsoft.ts`, `packages/scheduling/src/index.ts` (exports), `packages/scheduling/test/calendars-microsoft.test.ts` (new)
- `packages/server/src/connectors/types/microsoft-calendar.ts`, `packages/server/src/schedule/calendars/microsoft.ts` (new); `calendars/provider.ts`, `connectors/types/index.ts` (registration only)
- `packages/server/test/schedule/calendar-fake.ts` (additions), `microsoft-calendar.test.ts`, `packages/server/test/live/schedule-microsoft.live.test.ts` (new)
- Locale files (as above), `.env.example`, `THIRD_PARTY.md` (rows), `docs/HUMAN_TODO.md` (one item), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/egress/**`; TSCH2S02's tests (`google-calendar.test.ts`, `calendars-google.test.ts`) and TOAU's tests; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/schedule/microsoft-calendar.test.ts packages/scheduling/test/calendars-microsoft.test.ts packages/server/test/schedule/google-calendar.test.ts packages/scheduling/test/calendars-google.test.ts packages/server/test/connectors` passes
- `node tools/checks/egress-only.mjs`, `env-example.mjs`, `pnpm check:licences`, `pnpm check:no-crm-code` pass; `pnpm test:live schedule-microsoft` without the token prints the skip line
- your report has `New test time: <n> s` (vitest JSON reporter, files you added; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- The sync job (TSCH2S04); the procedures (TSCH2S06); Google changes beyond a shared fix proven by a test.

## For the reviewer

Compare with the source and the Google exemplar: an answer's URL never reaches a request; all-day dates; the three repeat
rules; own events left out; no event text kept; token only as a placeholder. A duplicate of existing code (a second provider
interface, HTTP client, OAuth or zone code beside `@erp/scheduling`) is a MUST finding: replace it with the existing code.
