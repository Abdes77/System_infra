# Review of TADSS22a

Four problems found, all fixed, each with a test that fails without its fix.

1. **Serious: `figures_read_at` could promise more than was read when the worker's clock was ahead.** `beginRead` took the caller's `now` as it was. Figures were then marked as newer than they are, a right reading could not write over them until that time had passed, and `figures_read_at` lay in the future. Nothing upstream refuses this: `ads_due_begin` takes no time. Now a reading never starts after its lease was taken, by the database's clock (`notAfter` in `core/clock.ts`). Only with `APP_ENV=test` does a time more than 5 minutes ahead stay, because the tests run in 2027.
2. **Serious: `accountSpent` could read too low.** A day with spending of a campaign and no row of level `account` was left out in two cases: when it was older than 25 months and not cleared yet (the cleaning adds the campaigns' sum only later, slice by slice), and when it was today. The answer is now null as long as there is such a day. So it agrees with the archive before, between and after the slices.
3. **Medium: a reading of level `account` alone could set the account's spending to 0** although a campaign has spending on that day from an earlier reading. The check for `account_missing` looked only at campaign rows of this reading. It now looks at all of them when the reading does not hold level `campaign`.
4. **Small: a stopped reading could go on after its days were cleared.** The limit of 24 months was checked for the days asked for, not for those of the stored cursor. Days already in the archive could get rows again and count twice (too high). Such a reading now begins anew.

## Checked and found right

- An older reading, two readings at once, a lost lease, a second completion: the lease and `read_at` hold, and the settings, account, reading, figures order of locks gives no deadlock.
- `figures_read_at` and `figures_through`: the start of the first page, also after a stop and over midnight; no move with another `judgedFrom`, a span that begins too late or ends before today, or a missing level. A clock that is behind promises less, never more.
- Another tenant's account is not found, and a reading of tenant A does nothing in a transaction of tenant B.
- Negative, broken and unsafe numbers fail the page as a whole; a sum over the safe integers throws.
- The cleaning: campaigns before the account's row of a day, archive and deletion in one statement, two at once archive once; changes in flight, of living objects and of running plans stay.

## The builder's choices

All accepted: the row of 0 for a quiet day (with `account_missing` as its guard), `now` in `accountSpent`, `next` in `storePage`, `stopRead` and `failRead`, keeping creates whose object is not in the mirror.

## Left as it is, for later steps

- A row that only an older reading had is stored after a newer one completed, as attack case A6-8 asks. Its `read_at` is earlier than `figures_read_at`. It can only add spending.
- `figures_read_at` vouches for the levels in `levelsNeeded` only. TADSS22b must name `account` wherever `accountSpent` limits something (Meta, managed).
- `accountSpent` does not say how old its rows are: a day read once and not again keeps that figure. The caller must look at `figures_read_at` as well.
- `accountSpent` is null while today's campaigns were read and today's level `account` was not. TADSS22b should read both levels in one reading where a cap depends on it.
- `clearOld` trusts its `now`. A clock ahead by more than a month would clear days that may still be read again (counted twice, so too high) and free keys of changes early. Not changed: a month of room is kept, and the tests need a free `now`.

## Checks run after the last change (lane 3)

- `pnpm test packages/server/test/advertising`: 14 files, 382 tests passed.
- `tads-checks.mjs tests` with both files: 38 passed, ok. `free`, `scope`, `attacks --step TADSS22a`: ok.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0.
- One earlier run of `tads-checks.mjs tests` failed because I had started it beside my own run that breaks the code on purpose; the runs above came after that one had ended.
- The full `pnpm verify` was not run, as ordered.

## Files changed

- packages/server/src/advertising/core/clock.ts (not under "Owns": the only file that may judge a clock)
- packages/server/src/advertising/sync/figures-store.ts
- packages/server/test/advertising/clock.test.ts
- packages/server/test/advertising/keep.test.ts
- packages/server/test/advertising/sync/figures-store.test.ts
- docs/DECISIONS.md (two lines)
- autobuild/FABLE_OWED.md (the owed line)
- autobuild/reports/TADSS22a.review.md

No frozen contract file changed. Nothing copied from elsewhere.

## Second look: the cost of the statements

Of `TADSS22a-delta.patch`, by reading only: nothing was run and no code was changed. **No fault found: every rewritten statement deletes, zeroes and archives the same rows as before.** Three small points for later are below.

**Same rows**
- `clearFigures`: the window (`bool_or … partition by day, account_id`) runs before the `limit`, and the `where` cuts by tenant, day and account only. So it sees the account's row of a day exactly when the old lookup did, also when a slice ends inside that day. The order is unchanged: campaigns still go before the account's row.
- `clearChanges`: a change without a plan stays allowed through the added `c.plan_id is null`. A null `plan_id`, `parentKey`, `external_id` or `kind`, and an object that is not in the mirror, give null or false; `is true` makes both "stays", as before. For keywords all ad groups of that name must be `removed`, as before. For the others the unique key of `ads_objects` allows one row at most, so "it is removed" equals the old `bool_and`.
- `clearPlans`: the versions are counted after the plans are locked; a plan without versions counts 0, as before.
- `completeRead`: the columns inside each `not in` (`day`, `external_id`, plan `id`) are `not null`, so null cannot turn "not there" into "unknown". The update that sets rows to 0 was not changed. The `not in` in `accountSpent` is the one of my first review and is on `day` too.

**Deleting by `ctid`**
- Figures: the places are read and used in one statement, so under one snapshot. While it is open neither autovacuum nor pruning can give the place of a row it sees to another row. `VACUUM FULL` needs a lock that waits for this transaction.
- `storePage` and `completeRead` lock the account before they write figures. The cleaning locks the same accounts first, and its statement begins after that (read committed), so it sees what they committed. A second `clearOld` waits at `lockSettings`.
- Accounts cannot be deleted by an app role. A purge of the tenant that runs beside it can only make rows vanish, and the account with them.
- `ads_reads`, where the cleaning does not lock the account: `for update` waits for a worker and looks at the row again. A row that was moved is young and falls out.
- The tenant condition stands on every statement, also in every subquery, and row security stays below it. `tideq` is marked leakproof in PostgreSQL 16, so row security does not keep the planner from going to the places directly.

**Archived once.** Deletion and archive use the same materialized slice in one statement of one transaction. One difference: the sum is now taken from the slice, no longer from the rows the delete returned. The two are equal as long as every writer of `ads_figures` holds the account's lock. All writers of today do; a later one that does not could have a newer figure deleted and the older one archived. The comment at `clearFigures` states the rule.

**`linear.test.ts`** proves what it says for the statements it watches: with index scans, hash and merge joins off, a join or a correlated lookup shows as a node that runs once per row, and the planted case shows that it is found. It uses no stopwatch. It watches all statements of the cleaning, `storePage`, `completeRead` and `accountSpent`; `beginRead` is not watched and has no lookup per row. It proves cost, not equal results: those rest on `keep.test.ts` and `figures-store.test.ts`.

**For later, none of them blocks the step**
1. `packages/server/test/advertising/linear.test.ts`, line 37: parallel plans are not switched off. A parallel scan counts one loop per process, so with two workers a plain `select` shows 3 and the test would fail without cause. PostgreSQL plans two workers only from a table of about 24 MB, so this needs a much larger `ads_figures` or `ads_objects` in `erp_test`. Repair: beside line 38, `set local max_parallel_workers_per_gather = 0`.
2. `packages/server/src/advertising/core/keep.ts`, lines 132 to 134: `not in` and `in` are hashed only while the planner expects the list to fit in memory (8 MB by default), so "whatever the statistics say" in `figures-store.ts`, line 10, says a little too much. The list of all `removed` objects of a tenant holds keywords too and may pass that at roughly 80,000 objects (my estimate); it would then be read again for each old create. Only time, never a wrong row. Repair: leave keywords out of that list with `and o.kind <> 'keyword'`; a create of keywords never uses it.
3. `clearFigures` still reads and sorts all old rows of the tenant for each slice, as it did before. For one day's rows that is nothing; a first cleaning of a very large backlog could meet the limit of 5 seconds per transaction. Then nothing is deleted and no sum is wrong.

## Orchestrator

The full verify of the reviewed code was green (exit 0, 987 s), but the gate met the quadratic statements twice (a test over 5 s). They were repaired, looked at again (section above), and the full verify ran on the repaired code: exit 0, 935 s, 60,423 tests. The three small points of the second look go into TADSS00.
