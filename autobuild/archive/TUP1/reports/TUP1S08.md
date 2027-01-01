STATUS: DONE

# TUP1S08: the whole path, and what it costs

Two members of one role go the whole way over HTTP through the real server, and what the client draws is compared after each change. KUP4 has its second half (the largest arrangement the store takes) and KUP5 is new. KUP4's first half missed once on the way; what was slow in the loader is repaired and both measures pass.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout-path.test.ts 'path=6'`, twice in a row: `6 cases .. passed; path=6`, both times.
- `node autobuild/steps/tup1-checks.mjs cases tools/kpi/test/personal-measures.test.ts 'KUP4 largest=6' 'KUP5=6' 'measure KUP4:=4'`: `28 cases .. passed; KUP4 largest=6, KUP5=6, measure KUP4:=4`.
- `pnpm test tools/kpi/test/personal.test.ts`: `Test Files 1 passed (1)`, `Tests 7 passed (7)`. The file needed no change.
- `node tools/kpi/personal.mjs --only KUP4,KUP5 --gate`, alone, on the final code: exit 0, twice (numbers under `Readings:`). `node autobuild/steps/tup1-checks.mjs readings KUP4 KUP5`: `KUP4, KUP5 pass`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after the other: `verify: ok in 84.2 s`, `ok in 22.0 s`, `ok in 116.6 s`; `check` once more after the last lines of docs/DECISIONS.md: `ok in 120.2 s`.
- `node autobuild/steps/tup1-checks.mjs surface TUP1S08`: `12 path(s) changed by TUP1S08, none it must not touch; no test loosened, no new environment read` (run before this report was written).
- Because the repair touches shared code: all of packages/server/test/personal, packages/config/test/personal-{apply,ops,lists,never-widens,follows}.test.ts and packages/blocks/test/personal-lists.test.ts: `Test Files 25 passed (25)`, `Tests 391 passed (391)`.
- `pnpm verify` was not run, as the brief says.

Rule 14: platform-specific code, so no package was searched, none was added and no file was copied. Reused: `crmWorkspace` with its `extra`, `widen`, `overrideFeatures`, `p95`, `onDatabase`, `tenth`, `createPersonalWorld`, and `placesOf` of `@erp/config` to find what the largest arrangement may order.

Interfaces kept: `mustStay`, `stayingIds`, `loadPersonal`, `loadOwn`, `applyPersonalNav`, `applyPersonalPage` and `reconcileLayout` keep their signatures and what they answer; `config.resolved` sends the same statements (20 with the features off, 28 with them on); `kup4Reading` stays pure and its four `measure KUP4:` cases are unchanged; the two workspaces and the rounds of KUP4's first half are as they were.

Readings: autobuild/kpi.json holds the last one, KUP4 `{ withoutLayer: 2.32, largestLayer: 6.65 }` ms (limits 3 and 15) and KUP5 6.31 ms (limit 10). The largest layer is 65,406 bytes (of 65,536) in 44 targets over an app of 64 pages, all of it told in every answer. KUP5 has 1,911 of 2,000 blocks in the result, 190 of 200 menu items, 277 containers all ordered anew by a layer of 152,370 bytes.

All full readings, in their order, each a row of docs/KPI_LOG.md:

| | KUP4 without a layer | KUP4 largest | KUP5 | `config.resolved`, features off, p95 |
| --- | --- | --- | --- | --- |
| before the repair | **4.3 ms, missed** | 6.2 ms | 6.7 ms | 26.4 ms |
| after it, 1 | 2.5 ms | 7.2 ms | 5.66 ms | 18.2 ms |
| after it, 2 | 2.32 ms | 6.65 ms | 6.31 ms | 19.1 ms |

Repaired for speed: the loader of `config.resolved` for a user without a layer. A profile gave 2.5 ms at the median: 1.55 the settings, 0.33 the set of what must stay, 0.31 the user's row, 0.21 the end of the transaction. `mustStay` (packages/config/src/personal/stay.ts) made a map of every container of the app and now reads only what it needs: on 16 generated pages 0.30 ms before, 0.05 to 0.08 after. `loadPersonal` (packages/server/src/personal/load.ts) now makes that set while the user's row is on its way. Old and new `mustStay` gave the same ids in the same order in 12,000 comparisons (4,000 generated apps, three lists of kept ids each; 140,978 ids).

**How far the repair explains the pass:** not alone. The machine was slower during the missed reading: the side without any feature took 26.4 ms, against 18 to 19 ms afterwards and 15.4 ms at TUP1S05. A shorter profiling run of 700 rounds on the old code, between the two, gave 2.3 ms. The repair saves roughly 0.3 to 0.5 ms by the profile. On a machine as slow as in the first reading the first half may miss again; what is left is mostly the reading of the workspace's settings (packages/server/src/settings-module), which is not this step's. It stands as an open line in docs/DECISIONS.md.

## Faults planted, each restored

| Fault | Red |
| --- | --- |
| `load` answers no layout | `path 1` to `path 6`; KUP4 run live throws: `an answer told 0 of 44 targets` |
| the rows of the tenant in place of the user's | `path 2` |
| new things last; a new column last | `path 3`, both |
| `reconcileLayout` left out on the server | `path 6` |
| undo loses the layout before | `path 5` |
| what is hidden is drawn | `path 1` to `path 5` |
| KUP4's other side without `extra` | run live, throws: `compared with another app: 24 pages for 64` |
| KUP5's layer hides holders of about 1,000 blocks | run live, throws: `939 blocks in the result, fewer than 1900` |

For the first and the sixth row `path 5` was still wrong itself at that time (it compared with the menu from before `path 3`); it was repaired and the other rows were run after that. The limit held against the wrong side was not planted; `KUP4 largest 1` and `2` have the numbers for it.

Deviations:

- `value` of KUP4 is an object with a number for each half. `kup4Reading` without `largest` judges the first half alone and gives its number, because the four cases that were there assert that and may not change; `measure` throws when `largest` is missing.
- The largest side is asked in rounds of its own after the first half, 2,000 as well, not in the same rounds: its larger answers would leave garbage collection to the calls of the first half. It is still in turn with its own other side.
- One call of KUP4 may take 15 minutes (`WITHIN_MS`) in place of 5. A whole reading of both KPIs took four to five minutes here.
- The arrangement is made with `personal.layout.change`, one call a page, until the store answers `too_large`, so it passes the store of the server and every id is judged by it. That the bytes told equal the bytes stored shows that no id is gone.
- KUP5's layer is more than twice what a user may store, because an order of 2,000 blocks does not fit into 64 kB. So the reading is above what a real layer costs on such a page.
- `path 4` compares personal-answer.json with the other workspace of the world, since `path 3` publishes a new version in the first. The file was right as TUP1S07 left it.
- No browser test, as the brief says; the reason and what stands in its place are in docs/DECISIONS.md.

Skipped: none; the step has no live check.
