# TIMPVDS05a · Review

Three problems found in the live test, all repaired in `packages/server/test/live/intake-monday.live.test.ts`; one remark on a figure. The readings, the shell difference and the full run's record are right. No request went to `api.monday.com`; the live test was never run with a token.

## Found and changed

| | Severity | Problem | Change |
|---|---|---|---|
| 1 | Medium | "One group paged by itself" would not have settled the point. It took the first group of the first board with rows and asked for 500 a page: on a test account of a few hundred items the group ends on its first page and its cursor is never used, and the first group may be empty. Rows it lost were not noticed, since nothing was compared. | It takes the group with the most rows of a board it has read whole, asks first for at most half of them, and compares the ids with the whole read. It prints whether a cursor was used; a lost or repeated row fails the test as `rows_moved`, as with the cursor of another size. |
| 2 | Low | The multi-level board was walked with every column at 500 rows a page. Such an answer can be too large, or cost more than the budget, and then `items_count` and the leaf keys stay unsettled for a reason of the test's own. | Only the columns with options are asked for; only those hold the keys it looks at. |
| 3 | Low | `boards(ids:)` for a sub-item board was "answered 1" whichever board came back. | The id is compared; another board fails as `another_board`. |

`docs/DECISIONS.md` has one line `- TIMPVDS05a (review):` for 1 and 2.

These parts run only with a token, so there is no committed test for them. They were run in a temporary copy against the made-up vendor `fakes/monday.ts`, with the gate resolving to `127.0.0.1` only (copy deleted):
- As it is: passed. The group gave 1,000 rows with a cursor, none lost; the multi-level board 6 rows, 2 of them top rows, 4 leaf keys and none unknown; the sub-item board answered. No name, id or token in the output.
- With one row taken from each page of the group, and a refusal of the users that holds a name and the token: exit 1, `one group: lost 3`, `rows_moved`, `users: not_allowed`; neither the name nor the token was printed.
- The other-board failure of 3 was not provoked.

## Remark, not changed

The request count of KIMP21 is not the same in every run. `.tmp/intake-sources/monday.json` held 950 after one run of the folder and one of four runs of `monday-cases.test.ts`, and 949 in the other five runs whose file I read afterwards. The row's 949 is the figure of the builder's run and of the file now. The other figures (rows, missing, repeated, pages, stops, badRequests, badBuilds, planted, found) were the same each time. I did not find the cause; the count is made in `kit.ts`, which this step may not change. The gate does not compare the count, so it cannot fail on it.

## Planted faults, each undone

| Fault | Check | Result |
|---|---|---|
| Guard of the live test always open (the line that opens the real gate replaced by a throw, so nothing could leave) | live test without its variable | red |
| The skip line worded otherwise | the same | red |
| KIMP20 with 1,736 rows | KPI rows against the file | red |
| K6 row with 324.60 kB | K6 row against `autobuild/kpi.json` | red |
| KIMP21 with 948 requests | KPI rows against the file | stays green: the gate does not look at that number (see the remark) |

## Read and compared

- KIMP20, KIMP21, KIMP22 against `.tmp/intake-sources/monday.json`: equal, each with "fake only: monday.com was not called".
- K6: row, `autobuild/kpi.json` and `.tmp/mo-k6.log` agree (68.7 ms, 324.66 kB). Main 324.63 kB at `cf5644d00`, which is the merge base, so +0.03 kB; written as a miss of SPEC's K6 in the report and in DECISIONS, never as "met".
- `.tmp/mo-verify-TIMPVDS05a.json`: 115,569 tests in 2,698 files, 0 failed, 64 skipped, begun 11:14:47 UTC; the eight monday files 721 passed; the shared files have the noted hashes. Exit 0 in 4,518 s stands in `.tmp/mo-verify-result.txt`.
- The guard: every call that could leave stands inside `describe.skipIf(!token)`; what is printed is counts, our own codes and lengths. Every point of "Not confirmed" that the brief lists is covered.
- `.env.example`, `docs/acceptance/suites.json`: as the brief wants. No file was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Run

After the changes, all 15 checks of the gate for this step: exit 0 (among them the live test without its variable, the sources folder, the `tsc` line, `accept:run` with its three suites, `typecheck` with `lint`, and `check`). `accept:run` wrote new times into `docs/acceptance/suites.json`. As the brief says, K6 and the full verify were not run again: the full run is from before my changes, which touch only the live test, skipped in it, and `docs/DECISIONS.md`.
