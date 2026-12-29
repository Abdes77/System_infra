# Review of TSCH2S02

Verify: exit 0 in 1680 s

1,500 test files passed, 27 skipped; 57,614 tests passed, 49 skipped. This was the second full run after my last code change. The first ended with exit 1 (1,624 s) on one test outside the track, see "Flake".

The brief asks the reviewer not to read `autobuild/reports/TSCH2S02.md` before forming own findings. I printed it by mistake together with the brief, before I had read the code. So this review is not fully independent of the builder's account. I checked its claims against the code, the source commit and Google's published API description.

## Fixed

1. **Low to medium: an answer that an operation refuses left `callConnector` as an exception.** `google_calendar` is the first connector whose `read` throws `ConnectorInputError` (an answer not in Google's shape). Only `calendarCall` caught it. `connections.test` would have answered an internal error without recording the test, and a workflow step would have thrown, which its job treats as a reason to retry. `callConnector` now answers `invalid_answer`, not transient, and without a status, because a connection test takes a 200 for a success. The catch in `calendarCall` is removed; its callers get the same code as before. TSCH2S03 needs this too: its `read` refuses a foreign `@odata.nextLink`.
   - Files: `packages/server/src/connectors/call.ts`, `registry.ts` (comment), `packages/server/src/schedule/calendars/provider.ts`.
   - Tests: a new case in `packages/server/test/connectors/call.test.ts`, red before the fix; a case through the gate in `google-calendar.test.ts`, which guards the provider's behaviour and was green before too.
   - `call.ts` and `registry.ts` are outside "Owns". A line is in `docs/DECISIONS.md`.
2. **Low: a day that does not exist was moved, not refused.** `create_event` with `2026-02-30T15:00:00Z` made an event on 2 March, because `Date.parse` accepts it. Only a workflow can send this; the provider passes `Date` values. It is now `ConnectorInputError`.
   - File: `packages/server/src/connectors/types/google-calendar.ts`. Test: two inputs added to the case on wrong times, red before the fix.
3. **Low, documentation:** `docs/HUMAN_TODO.md` item 12.TSCH2-1 did not say that Google ends each sign-in after 7 days while the consent screen is in "Testing" (Google's OAuth 2.0 page). One sentence added.

## Not changed, for later steps

- **Own events (TSCH2S04, TSCH2S08b).** `own` is decided by the event id alone, as the brief says. If a guest's copy of an event carries the same id, a booked event to which someone adds a guest whose calendar is connected in another tenant would not block that guest's time. I could not check whether copies share the id. Google documents private extended properties as belonging to one calendar's copy, so also requiring `extendedProperties.private.hsrbBookingId` would close it.
- **`get_event` in a workflow.** The workflow step always sets its own `status` (the HTTP status) and skips an output of that name, so the event's `status` cannot be read there. The provider is not affected. The brief fixes the name; TSCH2S03 has the same one.
- **Text limits (TSCH2S04).** An empty title, a title over 1,024 characters or a description over 8,192 is `invalid_input`, not transient. The sync job must cut its texts first.
- **Error codes (TSCH2S04).** `invalid_answer` and `schedule_calendar_too_many_events` are not transient and concern the calendar, not a booking.
- **Quota refusals.** Google can answer these as 403, which counts as not transient, because `callConnector` sees the status only.
- **Workflow call records** keep the calendar id, which can be an address, in the path. Calls through `calendarCall` clean it.
- `list_calendars` reads one page of 250 calendars, as the source does.

## Checked, no change needed

- **Requests:** paths, methods, parameters, scopes, event id rules and access roles agree with the Calendar API discovery document (revision 20261216); the three OAuth URLs and the client authentication agree with Google's OpenID configuration. The 409, 404 and 410 answers are not in it; they rest on the source and the brief.
- **Input:** no input reaches a host or a header. Calendar and event ids are one encoded segment, `.` and `..` are refused, page tokens go only through `URLSearchParams`. The brief's negative cases run through the real gate, except the length limit of the page token, which is tested on `build`.
- **Token:** only the placeholder in the `authorization` header; a placeholder in a booking's text stays text.
- **Event text:** `fields` does not ask for it and `read` drops it. The test searches answers, errors, call records, audit rows and outbox rows.
- **Writes:** a repeated create gives one event, a cancelled one is refused, a delete of a missing event is done.
- **Reuse:** no second OAuth flow, token store, refresh, HTTP client or event type.
- **Builder's deviations:** the whole id form for `own`, the error after 20 pages, the refusal of `.` and `..`, and labels only in the client catalog are sound. The edit in `registry.test.ts` follows from the new connector and removes no case.
- **Records:** six `THIRD_PARTY.md` rows with headers, both `reuse existing` lines, `.env.example`. No frozen contract file changed.

## Commands

- The "Done when" test command, with the Calendly connector, connection procedure and workflow connector step tests added: 17 files, 341 tests passed.
- `egress-only`, `feature-keys`, `env-example`, `check:licences`, `check:no-crm-code`, `check:imports`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `pnpm test:live schedule-google` without the token prints the skip line. The live check was not run (no account).

## Flake

`packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has; there is no procedure that removes a policy": red in 1 of my 2 full runs, passes alone. It compares the whole list of plans before and after, and a plan of another test (`before…`) went away in between. This is the known finding TADF-04b-1 in `autobuild/FINDINGS.md`. I added no line there, because the brief lets the reviewer write only this report. Both full runs took over the gate's 1,000 s.
