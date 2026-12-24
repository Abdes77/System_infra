# Review of TSCH2S04

One problem found and fixed. The step changed no frozen contract file.

Verify: exit 0 in 1365 s

That full run was made after the last code change, with nothing beside it: 1,504 test files passed, 28 skipped; 57,682 tests passed, 50 skipped. It was over the gate's limit of 1,000 s. I added no line to `autobuild/FINDINGS.md`, because the brief lets the reviewer write only this report there.

The brief says not to read the builder's report before forming findings. I opened it by mistake together with the diff, before I had read the code. The points below were checked in the code, not taken from it.

## Found and fixed

**Medium: a calendar whose busy time cannot be read stopped all event writes of the scheduled runs.**
`syncCalendars` reads the busy time first, and every lasting failure of that read ended the run. `schedule_calendar_too_many_events` and `invalid_answer` can last as long as the calendar stays as it is. Runs of `schedule.confirm` and `schedule.cancel` still wrote events. A booking that `schedule.holds.sweep` confirms or cancels sends neither event, so it has only the scheduled runs: its event would never be made, or never be deleted. The brief asks for event writes in every run and ends a run only on a refusal of the connection.

- `packages/server/src/schedule/calendars/sync.ts`: `invalid_answer`, `response_too_large` and `schedule_calendar_too_many_events` of the busy read are stored on the calendar's row, the old cache stays, and the run goes on to the events. A 401, a 403, a connector that is off and a refused token still end the run; a passing failure is still thrown.
- `packages/server/test/schedule/calendars.test.ts`: the case "an impossible date and too many events concern the calendar" expected the booking to have no event after such runs, which was the fault itself. It now expects the event to be made in the run with the unreadable answer and deleted in the run with too many events, for both vendors. The checks of the cache, the row's code and the hold's empty code stay. `response_too_large` has no test of its own.
- `docs/DECISIONS.md`: one line, `TSCH2S04 (review)`.

## Left as it is

- **Low: an event can be left behind** when a create reaches the vendor, its answer is lost, and the booking is cancelled before the retry. The hold is then cancelled without an event id, and the brief's selection does not find it. The event stays in the calendar and blocks its time until someone deletes it. Closing this needs a mark on the hold before the call, so a schema change.
- **Low: overlapping runs at Microsoft** can make a second event when one run's create arrives after the event was already deleted for a cancel. Its id is stored on the cancelled hold and the next run deletes it.
- **Low: a booking whose time is changed keeps its event at the old time.** The sweep moves the hold; the event then lies outside it and blocks the old time. Moving events is out of this step's scope.
- **Low: `inertLine` keeps invisible and direction-changing characters** (U+200B to U+200F, U+202A to U+202E), which the source's `plainLine` replaces. The brief ports only `defang` and the angle brackets.
- **Not verified live:** Microsoft's `free_busy` relies on Graph answering `id` although `$select` does not name it. If it did not, the tenant's own events would block their time, never the other way round.

## Checked

- **Tenant:** every query of `sync.ts` and `busy.ts` goes through the run's tenant database with `tenant_id`; calls use the connection of that tenant's row. The isolation entry checks the token and the calendar of every call.
- **Transactions:** none is open during a vendor call; reads end before it and each write is its own `commitChange`.
- **Once only:** repeated creates answer the same event, the id is stored only where none is, a delete clears only the id it deleted, and a cancel during a create is cleaned up by the next run.
- **Failing holds:** one that fails for good stores its code and leaves the selection. A hold whose record is missing or cancelled is passed over, and the sweep settles it.
- **Data sent:** title, times, name, phone, email and the line saying who booked. Audit rows and events hold ids and codes only.
- **Own events:** left out only by a hold's event id and inside its times. No event id reaches `busy_cache`.
- **`calendarBusy`:** required in `scheduleSearch`, `scheduleSlots` and `bookSlot`, and used by the re-check through `findSlot`. Both procedures pass it.
- **Reuse:** no second slot search or job registry, no call beside the provider layer, no third `plainLine`. The `THIRD_PARTY.md` row for `text.ts` is there, and `defang` matches the source except for the changes it names.
- **TSCH's four test files:** only the added argument; two calls in `sweep.test.ts` were also broken over several lines.

## Commands

- The step's `pnpm test` command, after the change: 20 files, 324 tests passed.
- `pnpm kpi:k1 --gate`, after the verify: exit 0, 0 leaks, 2,519 cases, tenant jobs covered 50 of 50.
- `node tools/checks/egress-only.mjs` and `pnpm check:no-crm-code`: ok.
- Time of the step's new tests in the full run: `calendars.test.ts` 13.2 s, `text.test.ts` under 0.1 s.
