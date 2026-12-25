# Review of TSCH2S10

Reviewer: Opus 5.6. My findings were listed before I opened the builder's report. No code or test changed; no frozen contract file changed (by the step or by me).

## Found and changed

Corrections in the documents are added lines: the step's own check allows no removed line in them.

1. **Medium, `docs/RUNBOOK.md`, "a booking's event was not written":** the SQL sets the tenant for the whole session and named no address. Through the pooler that setting can stay on a shared connection and the update can run on another one. Tried on the local database: the setting survives a commit, and the update without a tenant changes 0 rows. Added: the direct address, one session, closed afterwards.
2. **Medium, same section:** "clear the code so that the job tries again" does not work for `schedule_calendar_event_deleted` at Google (the event's id is made from the booking's, so the same code returns), and a code on a cancelled hold (the delete failed, the event is still there) was not mentioned. Both added.
3. **Medium, `docs/RUNBOOK.md`, "stops syncing":** the code of an ended sign-in, `oauth_refresh_failed`, was missing, and so was `oauth_not_connected`. Nor did it say that `error_code` clears itself at the next read that works, and that a renewed sign-in with the same connection starts no run (up to 300 seconds). Added.
4. **Medium, `docs/BUILD_REPORT.md`:** the known gaps were listed without their consequence. TSCH2S08a and TSCH2S08b say that TSCH2-07b-2, TSCH2-10-1 and TSCH2-08a-1 can end in two bookings at one time, for a member who reads only their own bookings. Added.
5. **Low, `docs/RUNBOOK.md`, "events left behind":** "delete it" could be read as deleting the event of a booking that still stands, which Google does not make again. Added which events to delete.
6. **Low, `docs/HOWTO.md`:** added that the schedule must be bound, the redirect URL under `DEPLOY_MODE=test` (no `app.`), what a user's own store throws instead of answering, and that `liveBooking` answers null for a user. A blank line before the first new heading.
7. **Low, `autobuild/UI_DEFERRED.md`:** the screen details of TSCH2S06's report (read-only calendars, last sync, error) were left out. Added below the table, and a blank line before the heading.
8. **Low, `THIRD_PARTY.md`:** the row of `text.ts` (`inertLine`) lacked one change its header names, the removed invisible characters. Row completed.
9. **Low, `.env.example`:** the comment of `GOOGLE_CALENDAR_LIVE_TOKEN` now names `calendar.calendarlist.readonly` and `calendar.events`, as the brief asks. `docs/HUMAN_TODO.md` 12.TSCH2-1 and 12.TSCH2-2 already name the connectors' scopes; the two live tests name none.

## Checked, correct

- Against the code: the four caller functions, `bookingSeenBy`, the refusal codes, offer lifetimes, sources and the one-booking rule; the four procedures with grants and features; the 300 s, 120 s and three-in-a-row numbers; which failures go on the hold and which on the calendar; scopes and hosts; migrations 3730 to 3733; `lockBeforeSwap`; `TURN_TOOL_PROVIDERS`.
- `TSCH2-10-2` is real: `schedule.slots` has no bound on `from`, and the date helpers it uses throw a plain error for the year 9999 and beyond (run in a scratch file).
- Readings against `docs/KPI_LOG.md` and TSCH2S09b's report: equal. TSCH2S08a and TSCH2S08b ran on Fable by their reports and `autobuild/state.json`; `autobuild/plan.json` names Opus for them again since `3f1165507`.
- `THIRD_PARTY.md` has a row for each ported calendar file, `booking-callers.ts`, `ai/tools/schedule.ts` and the test data. The reuse lines I compared with the code hold.
- The `Deploy:` line: the track's added source lines read no `process.env`, and its only migrations are 3730 to 3733.
- The one changed line of `autobuild/FINDINGS.md` (TSCH2-09-2) is the one the brief names. Nothing other tracks wrote was changed.

## Commands

All checks of the step in `autobuild/plan.json`, run after my last change to the documents: exit 0, among them `node tools/verify.mjs --only check` (58.3 s), `pnpm test packages/api-contract/test/contract.test.ts` (it printed vitest's "close timed out" notice after the tests), `report.mjs --extras`, `owner-docs.mjs`, `findings.mjs --report`, `check:licences` and the check for removed lines.

Not run: the full `pnpm verify`. Only documents and one comment changed, and the brief asks for no full run here; the last one is TSCH2S09b's (exit 0 in 1054 s).
