# Keeper's repairs 7: handover for a stranger

**State (25 December 2026, 05:05 UTC): a READY BRANCH, accepted by chain C's session, not merged and without a pull request.** Chain E, the next keeper, brings it through. Branch `claude/keeper-repairs-7-c`. The last commit that changes anything but documents is **d42643fdfc**. It began at main fccd63fb6; main f4948a84c (pull request 225) is merged in (ab3278b0e); newer main is NOT.

More to read: the report `autobuild/reports/keeper-repairs-7.md`; the rulings K7R1 to K7R6 in `docs/DECISIONS.md`, "Keeper's repairs 7"; the findings K7-F1 to K7-F7 in `autobuild/FINDINGS.md`.

## The six items

| Item | What it is | Commits | Review |
| --- | --- | --- | --- |
| 1 | `markup.test.ts` counts work instead of time | 64b7779b3, 76f148e70, f2a6d34b0 (comments) | rejected once, repaired, accepted at 76f148e70 |
| 2 (order 528) | the last answer stays after a refused read | 891845530, d4c5ea433, 0812d1ae7, 7cc29b435 | three looks, accepted, closed |
| 3 (order 634) | the lifecycle isolation case near its 5 s limit | e4dff2396, 7a0bcc1fa, d42643fdfc | accepted; the last commit came after it |
| 4 | "load more" after `invalid_cursor` starts the list over once | dee2b7cfb, 76f148e70 (its two runtime files), 225bca47d | accepted, points closed |
| 5 (order 697) | `totals-tenant-parallel.test.ts` red on GitHub | 8e20760d5, 1411822cf | accepted at 1411822cf after a recheck |
| 6 (order 696) | a file of the first person saved for the next user | e0a38d8ac, 4b73d29c5 | accepted at e0a38d8ac; 4b73d29c5 repairs its two low points |

The title of 225bca47d names item 5, but the commit holds only item 4's review point (and documents). 76f148e70 holds item 1 and a small part of item 4.

## The files of each, so that one can be taken alone

Items 1, 3 and 5 are test files only and stand alone: `git checkout claude/keeper-repairs-7-c -- <files>`.

- Item 1: `packages/blocks/test/chat/work.ts`, `packages/blocks/test/chat/markup.test.ts`.
- Item 3: `packages/server/test/isolation/lifecycle.test.ts`.
- Item 5: `packages/records/test/totals-tenant-parallel.test.ts`.

These turn other chains' runs red, so they are worth taking first.

Items 2 and 4 belong together (they share `cache.ts`; do not take one without the other):

- `packages/runtime/src/data/`: `cache.ts`, `errors.ts`, `index.ts`, `keys.ts`, `optimistic.ts`, `queries.ts`, `timeline.ts`, `RuntimeDataProvider.tsx` (all but the `csv` memo); `packages/runtime/src/nav/prefetch.ts`.
- Tests: `packages/runtime/test/data/after-refusal.test.tsx`, `stale-cursor.test.tsx` (item 4), `offline-reads.test.tsx`; `packages/runtime/test/render/after-refusal.test.tsx`, `prefetch.test.tsx`; `packages/runtime/test/timeline.test.tsx`; `apps/client/test/search-refusal.test.tsx`.

Item 6 needs only `ownCache` of `cache.ts`, which main has:

- the `csv` memo in `packages/runtime/src/data/RuntimeDataProvider.tsx`, `printPage` in `packages/runtime/src/render/OpenPageProvider.tsx`, the test `packages/runtime/test/render/late-download.test.tsx`.

## What ran, and on which head

| Head | What | Result |
| --- | --- | --- |
| 5bc778d14 | `pnpm check`, `pnpm lint`, `pnpm typecheck`, frozen (54 files), e2e-gate (0 exceptions) | ok |
| 5bc778d14 | packages/runtime, packages/blocks, apps/client | 161 files, 2,560 tests, green |
| 5bc778d14 | one whole `pnpm verify`, 50 minutes | EXIT 1: 110,762 green, 63 skipped, 1 red (below) |
| 5bc778d14 | whole `pnpm test:e2e`, 209 tests | 209 of 209 green, ended 05:14 UTC |
| d42643fdfc | `packages/server/test/isolation/lifecycle.test.ts`, its package's `tsc`, biome on the file, frozen | 17 of 17, three times; ok |
| 3a0be8f90 | K6 with `--gate`, twice, against main fccd63fb6 twice | 63.6 and 83.5 ms (before: 102.3 and 80.4), shell 322.0 kB (before: 320.8): passes, not slower |

After 5bc778d14 only documents and one line (with its comment) of item 3's test set-up changed. K6 ran before the merge of main; the product files of `packages/runtime` have not changed since.

**The one red of the verify**: `packages/server/test/intake/ai-map-request.test.ts:610`, "fit, in under a second", a limit read from the clock: 1,158 ms on the full machine, alone green 3 of 3. Not our file; finding K7-F6. No verify of this branch has exited 0.

## NOT VERIFIED (word for word from the ready report, sent 05:03 UTC)

"a verify that exits 0; the rest of the browser suites; K1 (no server code touched); item 4 with the real calendar block."

Since then the browser suites have ended, all green (table above); the other three points stand.

## Late edits that no independent review saw

- d42643fdfc, item 3: one line of the set-up. The stopped export is created with `notBefore: new Date()`, so that it is due in whole milliseconds.
- 4b73d29c5, item 6: the repair of the reviewer's two low points. A late refusal goes through the owner check too (`own` in the `csv` memo), and `printPage` writes no console warning for another user. It has a test that was red first.

## Findings and whose they are

| Finding | What | Owner |
| --- | --- | --- |
| K7-F1 | other tests that prove an order of growth by the clock | the next keeper |
| K7-F2 | the app's own query client (`apps/client/src/api.ts`) keeps its last answer after a refusal | the next keeper, with TUI01 (shell and settings pages) |
| K7-F3 | blocks that say nothing, or the wrong thing, once a refusal emptied them | the tracks of the blocks |
| K7-F4 | two tests that demand plans with workers without an `analyze` of their own | the next keeper |
| K7-F5 | `packages/runtime/src/data/print.ts` `download()` has no owner check (by reading) | TUI10 |
| K7-F6 | the one-second limit of `ai-map-request.test.ts` | TIMPA (TIMPAS06B) |
| K7-F7 | **OPEN, a fault of the product**: `claimOperation` (`packages/server-admin/src/lifecycle/tick.ts:185`) misses an operation created in the same millisecond | chain F, whose `claude/chain-f-lifecycle-1` rewrites that line; else the next keeper. The repair is written in the finding; it needs a red test, a review and K1 |

Where no owner was agreed with a track, the table is a proposal.

## The merge of main

A dry run of d42643fdfc with main 8bd90d915 conflicts in four record files only: `autobuild/FINDINGS.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`. All are entries added at the same place: keep both sides. No code conflicts. Main will have moved: run the dry run again (`git merge-tree --write-tree HEAD origin/main`). TUI10 also changes `RuntimeDataProvider.tsx` (printing, not the `csv` memo). After the merge: check, lint, typecheck, frozen, the three folders above, items 1, 3 and 5's files, and one whole verify.

**Deploy:** no migration, no variable, no start-up check, no online step.
