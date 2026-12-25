STATUS: DONE

# TSCH2S06: procedures schedule.calendars.list, connect, choose, disconnect

## Done when

Verify: exit 0 in 1604 s

1509 test files passed (28 skipped), 57805 tests passed (50 skipped). One full run in the background after the last code change
(`.tmp/tsch2-verify.log`), nothing beside it; only this report and one line of `autobuild/FINDINGS.md` changed after it.

- `node tools/verify.mjs --only typecheck`: 39 of 39 tasks, `verify: ok`. `--only lint`: `verify: ok`. `--only check`: `check ok`.
- `pnpm test` of `procedures/schedule-calendars.test.ts`, `procedures/schedule.test.ts`, `api-contract/test/contract.test.ts` and
  `billing-stage/matrix.test.ts`, together with `packages/server/test/schedule`: 21 files, 368 tests passed.
- `node tools/checks/feature-keys.mjs`: `feature-keys ok: 64 feature keys, 334 procedures, 33 blocks`.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2533 cases, 0 failed; tenant tables covered 98 of 98; tenant procedures covered 229
  of 229; tenant jobs covered 50 of 50)`; 225 procedures before this step. After it only two comments changed (`sync.ts`,
  `isolation/world.ts`); the full verify ran the isolation suite again.
- `docs/DECISIONS.md` has the line `TSCH2S06: reuse existing connections.create, ...`.

New test time: 9.0 s

(vitest JSON reporter, file span of `schedule-calendars.test.ts`, 20 tests.)

## What was built

- `packages/server/src/schedule/calendars/link.ts` (new): `listCalendarLink`, `connectCalendar`, `chooseCalendar`,
  `disconnectCalendar`. Contract group `schedule.calendars`, handlers, architecture row, matrix entry, isolation inputs.
- `connect`: grant `customize` at the request path, then `config.edit.workflows` in the handler (`FORBIDDEN`), then
  `connectors.oauth` (`VALIDATION` `oauth_off`), the tenant's connection, the connector, `startOAuthFlow` unchanged, one
  `commitChange`.
- `choose`: lock order is the settings row (booking lock), the calendar's row, the holds. A test holds the booking lock and shows
  that `choose` waits for it with the calendar's row still free.
- Reuse: `startOAuthFlow`, `readOAuthStatus`, `readConnection`, `lockConnection`, the provider layer, the job of TSCH2S04.
  Platform code, so no registry search; nothing copied, no `THIRD_PARTY.md` row.

## Points for the reviewer

- `customize` implies `config.edit.workflows` in `grantsOf`, so no role gives the first alone. The test tells the request path
  (`testApp({ holdsGrant })`) that a member holds `customize` while their own grants lack the second: 403, nothing written.
- The K1 swap of `choose` names the id of B's calendar while A may have no link yet, so it can be refused as
  `schedule_calendar_not_connected`. With A linked and signed in, the same swap is in `schedule-calendars.test.ts`
  (`schedule_calendar_unknown`, nothing written in either tenant). The world holds no `schedule_calendars` row, because the entry of
  `schedule.calendars.sync` in `isolation-jobs/schedule.ts` inserts that row itself.
- Audit rows and events name the connection and vendor, not the calendar: a Google calendar's id is often an email address.

Deviations:

- `packages/server/src/schedule/calendars/sync.ts` (not under "Owns") changed. A run that was making an event when another
  calendar was chosen stored the old calendar's event on the hold, which then never got one in the new calendar. A run now
  writes to a hold only while its calendar is still the tenant's (the calendar's row locked `for share` first), stops when it is
  not, and deletes the event it was making. The test for it fails for both vendors with the old `sync.ts`.
- The code for a workspace without `connectors.oauth` is `oauth_off` (the brief allowed either).
- In the read-only stage `list` makes no vendor call: a call writes its record and may store a refreshed token.

Skipped: none. No live check belongs to this step.

RUNBOOK lines (for TSCH2S10):

- After `schedule.calendars.disconnect`, events already in the calendar stay there; delete them by hand if they are not wanted.
- After `choose` of another calendar, the coming bookings get an event in the new calendar and the events in the old one stay. A
  cancelled booking whose delete was still waiting may leave its event in the old calendar.
- `connect`, also of the same connection, clears the chosen calendar and its busy time: choose the calendar again after a new
  sign-in. Until then no busy time counts and no event is written.

UI deferred (for `autobuild/UI_DEFERRED.md`):

- TSCH2, TSCH2S06: calendar settings: make a Google or Microsoft connection, sign in, pick the calendar (read-only ones shown
  but not selectable), show the last sync and the error, disconnect. Calls `connections.create`, `schedule.calendars.list`,
  `schedule.calendars.connect`, `schedule.calendars.choose`, `schedule.calendars.disconnect`.

Flakes and timings: `autobuild/FINDINGS.md` TSCH2-06-1 (full verify 1,604 s). No test failed.
