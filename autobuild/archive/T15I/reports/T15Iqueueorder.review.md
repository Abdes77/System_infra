VERDICT: APPROVED

# Review: the order of `fetch`, and the "too young" month of the archive test (T15I)

Independent review of the uncommitted change of 31 December 2026 on 218d63517f, by a reviewer that did not see the work. All runs between 22:27 and 22:45 UTC on 31 December 2026, single files. Mutations and simulations ran in a copy outside the repository (removed since), against the same local database. Nothing here has to change before the merge; the findings are notes.

## Findings

| # | Severity | Where | Finding |
| --- | --- | --- | --- |
| 1 | note | `docs/DECISIONS.md`, last entry | "Only the test harness and the consumer of `dead` fetch several jobs at once ... so nothing in the product ran out of order" is a little too strong: the consumer of `dead` is product code (`packages/jobs/src/dead.ts:92`, up to 20). `dead` has no per-tenant limit, so its claim is a join and not `any(...)`, and no order is promised there either. It did no harm: each dead job is written on its own, by its own id. |
| 2 | note | request text, not in the code | The time window. The old test is red from 22:00 UTC on the last day of a month, not from 13:00. The ticks up to 11 hours ahead only copy; those that create runs are at +0, +1 and +2 hours (`archive.test.ts:306, 308` and the case "a database that cannot be read"). "In the last hours of a month" in `docs/DECISIONS.md` is right. |
| 3 | note | `packages/db/src/queue.ts:1488-1491` | Ties: jobs sent one after the other fell in the same millisecond in 3 to 14 of 399 neighbouring pairs (two probes, two queues). The sort is stable, so they keep the order of the plan. The database has microseconds, but the job's `Date` does not. A note is enough: the product promises no order between jobs. A test that needs an order for two sends in a row can still fail very rarely. |
| 4 | minor, older than this change | the four files of part 3 (and `archive.test.ts`) | All can fail when a run is under way at the very turn of a month (seconds, not hours). See part 3. |

## 1. `fetch` sorts by `createdOn`

- **The claim is true.** `fetchNextJob` picks with `order by j.priority desc, j.created_on limit n` (CTE `next`), then `update ... where j.id = any(array(select id ...)) returning` for a queue with a per-tenant limit, `from next where j.id = next.id` for one without. Neither has an order on what is returned. pg-boss says so itself in `manager.js` ("where rows come back in claim order").
- **Nothing is lost.** The sort runs on the mapped array after the claim; it filters nothing.
- **Priority:** no `send` of this repository passes one (`queue.ts`, `send`: only `singletonKey`, `group`, `startAfter`), so every job has 0 and age is the whole order of the claim. If a priority is ever sent, this sort would have to take it in.
- **Retries:** a retried job keeps its `created_on`, so it comes first, as in the claim. **Per-tenant limit:** pg-boss gives an excess back before `fetch` sees the rows; not touched.
- **Callers:** `testing.ts:110` (50 at once, the one that gains), `dead.ts:92` (order does not matter), `drain.ts:522` (one job). `work` does not go through `fetch` and takes one job per loop.
- **The new case tests it.** Without the sort: red 3 of 3, and only this case. With it: green 6 of 6 for the whole file (24 cases). The ages are minutes apart, so no tie is possible. The `update` runs as `erp_dispatch` and is allowed. Each job has its own tenant, so the limit of 1 on `bulk` does not cut the batch. The 2 s expiry of the scratch queue cannot hit the 300 jobs: only an explicit `supervise()` expires, and this case calls none. It completes all it fetched, so the later cases find `bulk` empty.
- That it goes red without the sort depends on the planner; a later PostgreSQL could make it pass without the sort, never fail with it.
- `packages/jobs/test` with the change: 325 passed, 3 skipped.

## 2. The month that is too young

- **Right.** Old version at 22:30 UTC today: 3 cases red. With its `NOW` set to today 13:30 and 21:30: 18 of 18 green; 22:05: the same 3 red. New version: 18 of 18 green now, and with `NOW` at 23:59:30.
- Why: the month that ended 12 months ago is due (13 months) from the first instant of the next month. One that ended 11 months ago is due a month later.
- **Nothing that matters is tested less.** The exact limit is held by "a month is due once it ended more than 13 months ago", with fixed dates to the millisecond. With `ARCHIVE_AFTER_MONTHS` set to 12 that case fails (and 3 others while it is the end of a month); with 14 it fails too. What is gone is a second, coarser proof of 12 against 13 through the tick, which that case covers.

## 3. The same trap elsewhere (report only)

| File | Run (UTC) | Result | The trap of part 2 (hours) | A run across midnight (seconds) |
| --- | --- | --- | --- | --- |
| `packages/server-admin/test/lifecycle/archive-keep.test.ts` | 22:27:57, 32 s | 25 passed | No: it inserts its run by hand; no age is judged with the clock set ahead | Yes, by reading: `NOW` and the part are fixed at the start, but `plant` (`:179`) takes ids of the real time. Rows planted after midnight (`:208`, `:358`, `:818`) lie outside the part, so no file is made for them |
| `packages/server-admin/test/lifecycle/archive-keep-drop.test.ts` | 22:28:32, 10 s | 6 passed | No: the clock ahead (minutes, `:77`) is for leases only; the drop counts by the database's now, and the youngest month ended 14 months ago | Yes, simulated: 2 of 6 red. `monthStart` (`:32`) reads the clock at every call, so month `k` becomes another one within a case |
| `packages/db/test/lifecycle/archive-look.test.ts` | 22:28:45, 5 s | 9 passed | No: no clock set ahead, months of 15 and more | Yes, simulated: 2 of 9 red. `monthStart` (`:31`) gives the month of the case before once more, and `monthStart(-27)` (`:193`) already exists |
| `packages/db/test/lifecycle/archive-finish.test.ts` | 22:28:53, 8 s | 6 passed | No, as above | Yes, simulated: 1 of 6 red (`:37`): the month of the case before is already dropped |

`archive.test.ts` has the seconds trap as `archive-keep.test.ts` has it (rows planted with the real time, `:219`, `:428`, `:545`). The repair, if one is wanted: take the time once per file and use it everywhere, also for the ids of planted rows. The simulations moved only the clock of `monthStart`, not that of the database.

## Not checked

- `pnpm verify`, type checks, the split databases (`pnpm test:split`) and the full suite. `biome` was run on the three code files only.
- That `packages/server/test/inbox/ingest.test.ts` "email threading" was red for this reason (`autobuild/FINDINGS.md`, `docs/DECISIONS.md`): plausible (`interactive` gives a tenant two jobs at once), not reproduced, and not looked up which queue its jobs use.
- GitHub run 53043264929 was not looked at.
- The new case on another PostgreSQL version or with other planner settings.
- A real run across midnight at the end of a month.
