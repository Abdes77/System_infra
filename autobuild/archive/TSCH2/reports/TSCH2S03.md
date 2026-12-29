STATUS: DONE

Verify: exit 0 in 1727 s

1,502 test files passed, 28 skipped; 57,635 tests passed, 50 skipped. The run was made after the last code change, with nothing beside it (`.tmp/tsch2-verify.log`).

New test time: 1.9 s

(vitest JSON reporter: `microsoft-calendar.test.ts` 1.85 s, 18 tests; `calendars-microsoft.test.ts` 0.02 s, 3 tests.)

## Done when

- **Full verify:** the line above. Before it, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exited 0.
- **`pnpm test` of `microsoft-calendar`, `calendars-microsoft`, `google-calendar`, `calendars-google` and `packages/server/test/connectors`:** 15 files, 263 tests passed.
- **Checks:** `egress-only ok: 3208 files read`; `env-example ok: 171 variables declared`; `licences ok: 809 packages`; `no-crm-code ok: 1430 files`.
- **`env -u MICROSOFT_CALENDAR_LIVE_TOKEN pnpm test:live schedule-microsoft`:** prints `live schedule-microsoft: skipped, MICROSOFT_CALENDAR_LIVE_TOKEN is not set`.
- **Records:** `THIRD_PARTY.md` has 5 new rows; `docs/HUMAN_TODO.md` item 12.TSCH2-2; `docs/DECISIONS.md` has 6 `TSCH2S03:` lines.

## Searched (rule 14)

- Installed packages: no Graph client. npm registry, "microsoft graph calendar client": `@microsoft/microsoft-graph-client` 3.1.0 (MIT), `@microsoft/teams.graph` (MIT), `@microsoft/msgraph-sdk-core` (MIT), `@azure/msal-node` (MIT), `@microsoft/microsoft-graph-types` (MIT, types only). The clients send their own HTTP calls, so they cannot run as `callConnector` operations; the types were not needed beside the zod answer schemas. None used; nothing read from n8n.
- Microsoft's documentation was reachable: `calendarView`, create event (`transactionId`), delete event, list calendars, the event resource, single-value extended properties, paging, and the authorization code flow. The URLs, OAuth endpoints and `client_secret` in the body agree with the brief.

## Deviations

- **Paging with `$skip`.** The brief names only `$skiptoken`. Microsoft's paging page says a next link holds `$skiptoken` or `$skip`. `read` returns the skip token, or `$skip=<n>`, which `build` puts back as `$skip`. A link with neither, or on another host, is refused.
- **All-day events shifted into UTC.** The operation and the provider interface carry no business zone. The connector calls the ported `normalizeGraphEvent` with `Etc/GMT-10` for the first day and `Etc/GMT-13` for the day after the last: exact for offsets from -10 to +10 hours; up to +13 it can block one day more, never one fewer. Midnights are read as the date they name, as in the source. The pure function is unchanged.
- **Shared code moved.** The input checks of `google-calendar.ts` are now in `connectors/types/calendar-inputs.ts`, used by both connectors. The `create_event` input of both providers is `createEventInput` in `provider.ts`. Google's tests are unchanged and pass.
- **Outside "Owns":** `test/connectors/registry.test.ts` (it lists every connector exactly and names which have `oauth`; no case removed); `connectors/index.ts` (exports); `schedule/calendars/google.ts` (uses `createEventInput`); `ar-XB.json` (generated); one line in `autobuild/FINDINGS.md`.
- **Labels** are only in `packages/i18n/locales/en.json`, as for Google.
- **Times of an event** are sent in UTC, as the source does; the draft's `timeZone` is checked and not sent.
- **The default calendar** is listed with the id `default`, as the source does.

## Not proven (in HUMAN_TODO 12.TSCH2-2)

Microsoft's documentation does not say what a second create with the same `transactionId` answers. Built as the brief pins it (the earlier event). If Graph answers an error instead, the booking's event stops with that code. The live check only reads, so it does not prove this.

## For later steps

- **TSCH2S04:** `own` is true for any event that carries the property; your brief's rule to check the booking against this tenant needs the booking id (the property's value) or the event id from `free_busy` of both vendors. The `$expand` already returns the value; `read` drops it today.

Skipped: `MICROSOFT_CALENDAR_LIVE_TOKEN=… pnpm test:live schedule-microsoft` (no Microsoft account in the build): `docs/HUMAN_TODO.md` item 12.TSCH2-2.

Findings: `autobuild/FINDINGS.md` TSCH2-03-1 (the full verify took 1,727 s). No red test and no flake.

UI left out (rule 16): none in this step; the connection's screen belongs to the procedures of TSCH2S06.
