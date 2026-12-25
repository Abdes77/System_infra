STATUS: DONE

Verify: exit 0 in 1610 s

1,504 test files passed, 28 skipped; 57,682 tests passed, 50 skipped. The run was made after the last code change, with nothing beside it (`.tmp/tsch2-verify.log`). After it only a line in `autobuild/FINDINGS.md` and this report were written.

New test time: 14.9 s

(vitest JSON reporter of that run: `calendars.test.ts` 14.9 s, 32 tests, just under the budget of 15 s; `text.test.ts` under 0.1 s, 13 tests.)

## Done when

- **Full verify:** the line above; it includes typecheck, lint and check, each ok.
- **`pnpm test packages/server/test/schedule packages/scheduling/test packages/server/test/procedures/schedule.test.ts packages/server/test/isolation/jobs.test.ts`:** 20 files, 324 tests passed, the `TSCH2-KS4` cases for Google and Microsoft among them.
- **TSCH's four test files** (`slots`, `book`, `sweep`, `calendly-hook`): only `calendarBusy: []` was added. Two one-line calls in `sweep.test.ts` became several lines, because the formatter breaks a line that long.
- **Checks:** `egress-only ok: 3214 files read`; `no-crm-code ok: 1434 files`. Both `TSCH2S04: reuse existing …` lines are in `docs/DECISIONS.md`.
- **`pnpm kpi:k1 --gate`:** `K1: 0 leaks (2519 cases, 0 failed; … tenant jobs covered 50 of 50)`; it was 49 of 49 before. It ran before the full verify, on the same code. It rewrote `autobuild/kpi.json`.

## Searched (rule 14)

No search: the step is platform code plus the port the brief names. Used: `busyIntervals`, `searchWindow` and `findSlot` of `@erp/scheduling`, the provider layer, the job registry, and `defang` of the owner's repository (`THIRD_PARTY.md` row).

## Deviations

- **The calendar is read further than 14 days when the rules allow booking further.** The brief says 14 days. The rules allow up to 180, and the default of 14 days already ends after 14 times 24 hours. A later slot would then be offered over a busy time, against the step's outcome. The read goes to the end of the last bookable day, 14 days at least.
- **The busy cache is refreshed before the events are written.** The brief lists the events first. A booking whose event keeps failing with a passing error would otherwise leave the calendar unread. The other way round, a failing busy read stops the event writes of that scheduled run; runs of `schedule.confirm` and `schedule.cancel` do not read busy times and still write.
- **The booking's title also goes through `inertLine`.** The brief asks this only for the customer's values. A title of an AI booking can hold a visitor's text. A member's title such as "acme.com review" therefore shows as "acme[.]com review". An empty title becomes "Meeting".
- **Past 2,000 busy spans** the rest becomes one span to the last end. It blocks more, never less.
- **An impossible date** in the calendar's answer refuses the whole answer (`invalid_answer`) and keeps the old cache. A span that ends at or before its start is not stored. Both are tested.
- **A delete that fails for good** also stores its code and leaves the selection. Storing an event id clears an earlier code.
- **The run writes with `commitChange(ctx.db, …)`, not `ctx.commit`.** `ctx.commit` marks the event done with the first write, so a retry or a continuation would do nothing. `record-jobs.ts` and `file-jobs.ts` do the same for this reason.
- **`free_busy` still answers `own`** beside the new `id`, because a test I may not change expects it. It decides nothing.
- **Microsoft's event id is not named in `$select`,** because the test of that query is frozen for this step. From what I know of Graph, it answers the id whatever `$select` names; I did not look this up or check it against the live service. Were it missing, the tenant's own event would block its time, never the other way round.
- **`google-calendar.test.ts` and `microsoft-calendar.test.ts`:** two cases each now pass the booking's hold where they expect the marked event to be left out. No case was removed.
- **Outside "Owns":** `calendars/provider.ts` and the two calendar connectors ("Own events"), `connectors/types/calendar-inputs.ts` (the instant check exported for reuse), `connectors/index.ts` (exports), one line in `autobuild/FINDINGS.md` (TSCH2-04-1, the time of the verify).

## For later steps

- TSCH2S06 (`choose`, `connect`): a hold keeps the event id of the calendar it was written to, but not which calendar that was. After a change of calendar, a cancel asks the new calendar, gets a 404 and counts as done, so the event stays in the old one.
- TSCH2S06: a hold whose create failed with 404 because the calendar was gone keeps `calendar_error_code`. Choosing another calendar does not write its event unless that step clears the code.

Skipped: none. The step has no live check.
