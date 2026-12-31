# TSCH2S08a: review of the step's repairs

Scope: the step's own diff (`afc5834ff..9c38633f8`), read with `-- . ':!autobuild'`. I opened
`autobuild/reports/TSCH2S08a.md` only after my findings were formed and my first repair was written.

Verify: exit 0 in 1295 s

1,512 test files passed (28 skipped), 57,885 tests passed (50 skipped), after my last code change, nothing beside it.
After that run only a line in `autobuild/FINDINGS.md` (`TSCH2-08a-3`, the time over 1,000 s) and this report were
written; `node tools/verify.mjs --only check` and the three `findings.mjs` commands ran again after that line: exit 0.

## Problems found

1. **Low, repaired: a chosen calendar whose first read is refused blocked nothing.** F-3730's repair started from
   `busy_until`, which such a calendar does not have, so for as long as the calendar refused us (`http_401`, too many
   events) every time was offered and booked as free. That is the same defect as F-3730 (point 5 of the brief: "a stale
   or refused calendar blocks more, never less"). The step left out every never-read calendar because frozen cases
   offer and book before a first read. Those cases have no error code, so the refused one can be told apart.
   - `packages/server/src/schedule/calendars/busy.ts`: with `error_code` set and no `busy_until`, one busy span from
     `now` on. A calendar only just chosen, neither read nor refused, blocks nothing, as before.
   - New case in `packages/server/test/schedule/calendars.test.ts`, "F-3730: a calendar whose first read is refused
     blocks every time until a read works", for Google and Microsoft: nothing free, `bookSlot` refuses, no hold is
     left, and after a read that works the time is booked. Without the repaired line both fail
     (`expected 16 to be +0`).
   - Texts brought in line: `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, one new line in `docs/DECISIONS.md`, and
     the `fix` text of F-3730 in `docs/security/findings.json` and `findings.lock.json`.
   - Effect to know: while the first read is refused nothing can be booked. The calendar's settings answer the code.
     Item 4 of the builder's `For the chain session:` now holds only for a calendar whose first read has neither
     worked nor been refused (queued, or failing in passing, such as a 503).
2. **Trivial, repaired: the text of F-3730 said "without anyone being told".** The error code is answered by the
   calendar's settings (`readCalendarLink`). The sentence now says so.

## Checked, nothing to change

- `readCalendarBusy` against `refreshBusy` and `searchWindow`: `busy_until` lies 48 hours past the last bookable day,
  so a calendar that syncs is not blocked when the day turns. After the tenant raises `maxDaysAhead`, the new days are
  busy until the next sync (at most 300 s when it works). No import cycle; all four callers use the function, for the
  offer and for `bookSlot`'s re-check.
- The step's tests fail without its repairs. I took the new lines out: `TSCH2 attack 26` fails (374 times offered past
  the end), and so do four cases of `text-invisible.test.ts`.
- `inertLine` removes exactly the three characters the brief names; their neighbours stay.
- No earlier test was changed or loosened, no frozen file was changed, nothing was copied from elsewhere, and there is
  no duplicate of existing code: the repair reuses `searchWindow`, `scheduleRulesOf` and `readScheduleSettings`.
- The finding entry, its lock and `docs/BUILD_REPORT.md` agree.
- Not repeated by me: the builder's reverts of the guards in the spot-checks and its reading of points 1 to 4 and 6.
  They changed no code, and the brief limits this review to the step's repairs.

## Commands

- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/server/test/inbox/ai
  packages/server/test/procedures`: 91 files, 1,436 tests passed, with my repair in.
- `node tools/verify.mjs --only lint`, `--only typecheck`, `--only check`: exit 0.
- `node tools/checks/findings.mjs --closed TSCH2S08a`, `--schema`, `--report`: exit 0.

`autobuild/state.json` was already modified when I started; I did not touch it.
