STATUS: DONE

Verify: exit 0 in 1651 s

1,500 test files passed, 27 skipped; 57,612 tests passed, 49 skipped. The run was made after the last code change, with nothing beside it (`.tmp/tsch2-verify.log`).

New test time: 1.1 s

(vitest JSON reporter: `google-calendar.test.ts` 1.13 s, 16 tests; `calendars-google.test.ts` under 0.01 s, 4 tests.)

## Done when

- **Full verify:** the line above. Before it, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exited 0.
- **`pnpm test packages/server/test/schedule/google-calendar.test.ts packages/scheduling/test/calendars-google.test.ts packages/server/test/connectors packages/api-contract/test/contract.test.ts`:** 14 files, 258 tests passed.
- **Checks:** `egress-only ok: 3201 files read`; `feature-keys ok: 64 feature keys`; `env-example ok: 170 variables declared`; `licences ok: 809 packages`; `no-crm-code ok: 1426 files`; `imports ok: 3602 files`.
- **`env -u GOOGLE_CALENDAR_LIVE_TOKEN pnpm test:live schedule-google`:** prints `live schedule-google: skipped, GOOGLE_CALENDAR_LIVE_TOKEN is not set`.
- **Records:** `docs/DECISIONS.md` has both `TSCH2S02: reuse existing …` lines and five more on choices; `THIRD_PARTY.md` has one row for each of the 6 ported files.

## Searched (rule 14)

- Installed packages: no Google Calendar client. npm registry, "google calendar client": `@googleapis/calendar` 20.2.0 and `googleapis` 191.0.0 (Apache-2.0), `@squidcloud/google-calendar-client` (ISC), `gcal-service` (MIT), `google-calendar-subscriptions` (MIT), `gcal-cli` (ISC, 2015). Judged from the registry's listing, not from their code: they are API clients that send their own HTTP calls, so they cannot run as `callConnector` operations. None used; nothing read from n8n.
- Google's documentation was reachable. Checked against the Calendar API v3 discovery document (revision 20261216): `events.list`, `insert`, `get`, `delete`, `calendarList.list`, their parameters, scopes and event id rules. Checked against Google's OpenID configuration: the three OAuth URLs, PKCE S256, and that the token endpoint takes `client_secret_basic`, TOAU's default. The source's shapes held, with one addition: the role `writerWithoutPrivateAccess`.
- Not found in the documentation: the 409, 404 and 410 answers of a repeated insert and of a delete. They are kept from the source and the brief. The live check does not prove them either, because it only reads.

Deviations:

- `packages/server/test/connectors/registry.test.ts` is outside "Owns" but had to change. It lists every connector exactly (4 places, now with `google_calendar`), and one case said that no built-in connector has `oauth`. That case now says only `google_calendar` has it, and that it is usable only with `connectors.oauth`; its title changed to match. No case was removed.
- `packages/server/src/connectors/index.ts` exports `googleCalendar` and `GOOGLE_CALENDAR_HOST`, as it does for Calendly.
- Labels are only in `packages/i18n/locales/en.json`. `packages/server/src/connectors/locales/en.json` holds texts a connector sends itself (see `connectors/text.ts`); Calendly has no labels there and Google sends no such text.
- `own` needs the whole form of `googleEventId` (prefix and 32 hex digits), not the prefix alone. Google's random ids use the same alphabet, and a chance match would leave a busy time bookable. An instance of a series someone made from a booked event is therefore busy.
- A calendar id that is exactly `.` or `..` is refused: a URL parser reads it as a step in the path in every encoding. Ids that contain `/`, `..`, `?`, `#` or `%2F` reach the fake as one encoded segment.
- `busyEvents` throws `schedule_calendar_too_many_events` (not transient) after 20 pages with more left, and an answer in another shape gives `invalid_answer`. The source stopped silently, which would offer busy times.
- `free_busy` allows an answer of 4 MiB: a full page of 2,500 events can pass the gate's default of 1 MiB.
- `calendarCall` cleans a calendar id with an `@` from the call record, because Google's ids are email addresses and the record keeps the path. A call from a workflow does not go through `calendarCall`, so its record keeps the id in the path, as any connector's does.

For TSCH2S03: a `ConnectorInputError` thrown by an operation's `read` becomes `CalendarCallError` in `calendarCall`; `readBusyEvents` and `unlessGone` in `provider.ts` are shared; `CalendarProviderKey` and the list in `calendarProvider` get the second vendor.

Known limits: `list_calendars` reads one page of 250 calendars, as the source does. Google can answer a quota refusal as 403, which counts as not transient, because `callConnector` sees the status only.

Skipped: `GOOGLE_CALENDAR_LIVE_TOKEN=… pnpm test:live schedule-google` (no Google account in the build): `docs/HUMAN_TODO.md` item 12.TSCH2-1.

Findings: `autobuild/FINDINGS.md` TSCH2-02-1 (the full verify took 1,651 s). No red test and no flake.

UI left out (rule 16): none in this step; the connection's screen belongs to the procedures of TSCH2S06.
