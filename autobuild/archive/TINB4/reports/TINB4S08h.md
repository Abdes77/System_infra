STATUS: DONE

TINB4S08h: the two "after hours" cases of the booking tools close the week with `[]` on every day and set the clock through `replyHooks.now`.

## What changed (tests only)

- `packages/server/test/schedule/calendars-flow.test.ts`: `weekly: {}` is now `sameHoursOn([], '09:00', '17:00')`. Each mode (`silent`, `auto_reply`) runs at `2099-06-03T18:00:00Z` (Wednesday 12:00 in Denver, inside 08:00 to 17:00) and at `2099-06-04T03:00:00Z` (Wednesday 21:00 in Denver, outside), so 4 cases. The year is far ahead because the debounce compares this clock with the real time the message was stored. All assertions are unchanged.
- `packages/server/test/inbox/notice-cap.test.ts`: `office(false)` had the same `weekly: {}` ("closed" that was open 08:00 to 17:00 UTC on weekdays; it passed either way). It is now `[]` on every day.
- One line at the end of `docs/DECISIONS.md`.

## Done when

1. The OLD case at the time inside the hours. A temporary line set `replyHooks.now` to `2099-06-03T18:00:00Z` in the unchanged case, then the file was restored. `pnpm test packages/server/test/schedule/calendars-flow.test.ts -t "after hours"`:

       × after hours (silent) a turn has no booking tool: the customer would not hear of the meeting
       × after hours (auto_reply) a turn has no booking tool: the customer would not hear of the meeting
       AssertionError: expected [ 'offer_times', 'book_meeting', …(1) ] to deeply equal []
       Tests  2 failed | 26 skipped (28)

2. The whole file and the second repaired file. `pnpm test packages/server/test/schedule/calendars-flow.test.ts packages/server/test/inbox/notice-cap.test.ts`: `Test Files 2 passed (2)`, `Tests 41 passed (41)`. This includes the four cases at both fixed times; none skipped.
3. Plan checks:
   - `git grep -nE 'weekly: *\{ *\}' -- packages/server/test` finds nothing (the whole server test folder, wider than the check).
   - `git status --porcelain` lists no file under `packages/*/src`.
   - `node tools/verify.mjs --only typecheck`: ok. `--only lint`: ok. `--only check`: ok.
   - No full `pnpm verify`, as the brief says.

## Point 3: what was looked at

The files of `git diff d156b873f --stat -- packages/server/test packages/db/test packages/config/test`, searched for `weekly`, `afterHoursMode`, `replyHooks.now`, `setSystemTime`, `useFakeTimers` and `usFederalHolidays`:

- `inbox/notice-cap.test.ts`: had the mistake; repaired.
- `inbox/ai/cannot-answer.test.ts`: states its weeks in full and picks a zone far from midnight; left as is.
- `inbox/ai/emergency.test.ts`, `inbox/ai/reply.test.ts`: the closed week is `sameHoursOn([], …)`.
- `inbox/marked-notice.test.ts`, `inbox/leads/forged-sender.test.ts`: state an open week and `normal`.
- `inbox/ai/takeover.test.ts`, `inbox/ai/lead-scope.test.ts`, `inbox/leads/{job,decision-maker,lead-fields,unconfirmed-facts}.test.ts`, `isolation/{inbox,schedule}.test.ts`: leave the week at its default with `afterHoursMode: 'normal'`; no `weekly: {}`.
- The `packages/db` and `packages/config` tests matched none of these terms.

## Point 4: what `weekly: {}` means in the product

All in `packages/server/src/inbox/ai/settings.ts`.

- Saves no hours at all: Monday to Friday 08:00 to 17:00, Saturday and Sunday closed (lines 108 to 117, `weekly: weeklyHours.prefault({})` line 217, `hours: hours.prefault({})` line 329). US federal holidays are closed (line 218) and `afterHoursMode` is `set_expectations` (line 236). The default time zone is UTC.
- Leaves out one day: that day gets its default, so a weekday left out is open 08:00 to 17:00 and a weekend day left out is closed (`dayHours.default(...)`, lines 110 to 116).
- Closes one day: writes `[]` for it, and it stays closed.
- Is it told: yes. `packages/api-contract/src/contract/inbox.ts` line 279 says keys left out take their defaults, and `inbox.ai.settings.set` answers the whole filled value that was stored (`setSettings` in `packages/server/src/procedures/inbox.ts`). No issue or warning is raised. `set` replaces the whole value, so a day closed earlier and left out of a later `set` opens again if it is a weekday; the same contract sentence covers this. A future screen should send all seven days.

No `FINDINGS:` line: what is stored is stated in the contract and returned to the caller.

Deviations: `notice-cap.test.ts` was changed under point 3. Each of the two named cases now runs at two instants, as two permanent cases per mode.

Skipped: none.
