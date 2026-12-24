STATUS: DONE

# TADL2S06a: the pure rules: raising list, start table, end days, bids, errors, live.json

Built in a worktree of its own, on the commit of the review of TADL2S03, beside TADL2S04a.

## Done when

1. **`casesFor('TADL2S06a')` all pass, and `casesOf('start')` as a whole for the pure part.** `rules.test.ts`: 512 cases, each a test of its own; "of start.json hold as a whole" runs every case of `start.json` that gives both words. The other cases of that file (S07, S08) ask what the core does and belong to those steps.
2. **`raising.ts` names exactly the operations of `wire` and `linkedinAds`.** `raising.test.ts`: 23 and 7, 30 lines; each line removed, six lines too many (the five of the manager among them) and each wrong word at each line are found.
3. **Bids through the real wire.** `rules.test.ts`, "a bid, through the real wire": five goals (null too), three strategies, eight values for each of the two amounts (960 bids). Every sent one gives the three fields of `createAdGroup` with that goal; every refused one with a goal gives other fields, or both operations throw.
4. **Sweep of all pairs of words.** 15 by 15, with unknown, lower-case and empty words: `open_group` only over `DRAFT` (two pairs), no step for a word that is not in the table, `start` only over `DRAFT`.
5. **`startsAgain`.** Swept over 12 words, 6 ends and 5 values of `pausedBy`: true only for `COMPLETED`, or `ACTIVE` with an end that is over, and only when `pausedBy` is null.
6. **`live.test.ts`.** 27 points, all `open` (15 named, `result_repeat`, 11 from `WIRE_NOTES`); the five of `money` are points; `everPassed` false; the version is the wire's.
7. **`pnpm test packages/server/test/advertising/platforms/linkedin`**: 4 files, 564 tests, all passed.
8. **Gate.** `tadl2-checks.mjs` `free`, `cases TADL2S06a` and `scope` say ok; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exit 0. `report` and `verified` read this file, so the builder did not run them.

Verify: exit 0 in 1815.6 s

It was the full `pnpm verify` under the shared lock, after the last change to code, tests, cases and `docs/DECISIONS.md` (1583 test files passed, 26 skipped; 63185 tests passed, 48 skipped). The first full run was green.

Types in tests: checked once with a config below `.tmp/` that takes in the test folder: exit 0.

The tests were tried on 22 deliberate faults in the six files (a dropped condition, `<` for `<=`, a word moved to another line of the table, `everPassed` true): each was found, and each was undone.

Rule 14: no search; the step holds decisions of this platform and nothing generic. No dependency added, nothing copied. `src/days.ts` of the wire was read as an example only.

Provides: in `packages/server/src/advertising/platforms/linkedin/`
- `raising.ts`: `raising: Readonly<Record<string, { is: RaisingWord; why: string }>>`, `type RaisingWord = 'read' | 'setup' | 'lowers' | 'raises'`
- `start.ts`: `startOf(group: string | null, adGroup: string | null): { steps: readonly ('open_group' | 'start' | 'resume')[] } | { refused: 'end_day_over' | 'changed_outside' }`
- `start.ts`: `startAlone(group: string | null, adGroup: string | null): { steps: readonly 'set_status'[] } | { refused: 'end_day_over' | 'changed_outside' }`
- `start.ts`: `underRefusal(under: { complete; rows: { id, status, dailyMinor, endDay }[] }, row: { id, ours, dailyMinor, endDay }, at: { today: string; endDay: boolean }): 'end_day_over' | 'changed_outside' | null`
- `end-days.ts`: `startsAgain({ word, endAt, pausedBy, now }): boolean`, `groupRefusal({ rowPaused, word }): 'changed_outside' | null`, `runRefusal({ word, endAt, pausedBy, endDay, now }): 'end_day_over' | 'changed_outside' | null`
- `end-days.ts`: `startDay({ planDay, startDayDone, now }): string`, `endsBefore(firstDay: string, endDay: string): boolean`
- `bids.ts`: `bidToSend(goal: WireGoal | null, bid: WireBid): WireBid | { refused: 'bid_not_for_goal' }`
- `errors.ts`: `verdictOf(error: WireError, operation: string): { kind: 'plan_limit' } | { kind: 'not_the_account' } | null`
- `live.json`, and `cases/more-TADL2S06a.json`: 21 cases for S06a (`ask` `run` and `starts_again`), 4 whole changes for S11
- `now` is ISO text in UTC, `endAt` epoch milliseconds, `today` and all days `YYYY-MM-DD` in UTC

Deviations: none from the brief; two readings are written in `docs/DECISIONS.md`
- `startsAgain` takes `COMPLETED` by its word alone, also when LinkedIn's end is ahead or missing.
- `runRefusal` asks the new end first; a day or an instant that cannot be read is refused too.

For the reviewer, S10 and S11:
- The caller asks `underRefusal` before `startOf` or `startAlone`, and `runRefusal` before `startsAgain`; the functions do not call each other.
- `startDay` takes the entry `start_day` whenever it is there, as Q41.1593 says. When a change waits until that day has passed and its end day too, `endsBefore` says false and the wire's create throws ("The last day is over before the start"). Nothing is sent, but S10 should compare the end with today as well, so that it ends as `end_day_over`.
- `runRefusal` lets a later end through for one that says `ACTIVE`, is paused by our row and whose end is still ahead, as the brief settles: LinkedIn runs it already at that moment.

Skipped: none. Nothing was sent to LinkedIn; the live check is S16's, and every point of `live.json` stands open.

Size: 280 + 415
