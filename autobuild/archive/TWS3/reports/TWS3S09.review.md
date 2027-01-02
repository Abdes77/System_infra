Changed outside `autobuild/` and `docs/`: `packages/jobs/src/drain.ts`, `packages/jobs/src/registry.ts`, `packages/jobs/src/schedules.ts`, `packages/jobs/test/drain.test.ts`, `packages/jobs/test/schedules.test.ts`, `packages/server/src/sites/visits/among.ts`, `packages/server/src/sites/visits/source.ts`, `packages/server/test/sites/visits/among.test.ts`, `packages/server/test/sites/visits/source.test.ts`.

# Review of TWS3S09 · Folding

No way was found to count a page view twice, lose one, bring back a visitor who said no, or reach another company. Two faults were found and corrected, one of them in how the new question of a schedule holds others up. No path the builder may not change was touched, and no frozen contract file.

## Found and changed

1. **Without a worker host, the question of `among` could use up everybody's minute** (medium). The cron call does the worker's job in a drain with a budget of 12 s: first the schedules, then the events and jobs of all companies. The question waited up to 20 s whatever that budget was. A few companies that do not answer, or some thousand that do, would have left no time for events and workflows, every minute. Now `among` may be told how long the pass can wait (a third parameter, `withinMs`, optional), and `tenantsWithRows` names whoever it does not know by then. The drain gives all questions of a pass a quarter of what is left. A worker host gives no limit and behaves as the builder measured it. New cases in drain.test.ts (the question hangs, the event and both jobs still run), schedules.test.ts (the time is shared by all that ask) and among.test.ts. Line in docs/DECISIONS.md.
2. **`ya.ru` was a link and not a search** (small). It stands in the list of search hosts, but its `ya` was cut off as if it were a country. Two cases in source.test.ts.

## Looked at and left

- **A company that does not answer, with a worker host**: the other schedules of the same pass go first, but the next pass of that database waits for the question, at most 20 s. That is within the brief.
- **The mark of a click id stays** in `counted` of the visit when only advertising is taken back: 12 hex characters of a SHA-256, which only somebody who has the click id could match. It goes when S11 empties `counted`. For the chain session: decide whether `takeBack` should remove it at once.
- **A whole-looking `landing` that is a cut one**: a page view told before a yes to advertising and folded after it leaves its cut address (path and campaign) in `landing`. Nothing is in it that needs consent.
- The builder's deviations 1 to 9 were read against the code and are sound. The ceiling holds with them: a page has at most 30 parts, so at most 99 refs are kept for other things than links.
- `autobuild/state.json` was changed before this review and was not touched.

## Run

On the final code unless it says otherwise, each with exit 0:

- `pnpm test packages/server/test/sites packages/server/test/background/cron packages/server/test/isolation/queue.test.ts packages/server/test/regions/loops.test.ts packages/jobs apps/worker tools/checks`: 110 files passed, 1 skipped; 2,117 tests passed, 3 skipped.
- The command of "Done when": 39 files passed, 1 skipped; 568 tests passed, 3 skipped. This run was before the formatter rewrapped two lines; nothing else changed after it.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and `node tools/checks/automations-registered.mjs` (this one before the same rewrapping).

## Only read

- fold.ts and days.ts: the order of the locks against `takeBack`, `insertBeacon` and the writing of an outcome; every limit of the columns of 4523 and 4524 against the longest value the fold can write; late messages, moved beginnings and the caps.
- Both callers of `runSchedules` in the product (drain.ts, lane.ts), with `onClaimed` called twice, and the path of a schedule without `among`, which is as before.
- The builder's measurements (5,000 companies, 1,000 rows of 300 visitors, a million dropped page views) were not repeated. The new cases were not run against the builder's code.

Not run: `pnpm verify` as a whole and the list under "After the review", which belong to the orchestrator.

Verify: exit 0, code 8e9e013f8148e88c, 5930 s, 2027-01-01 19:12 UTC, 1 commands of the brief
