# Independent review: keeper's repairs 5, three rounds

Reviewed without sight of the work. Round 1: `git diff 72a6fb265 8ae59d7d8`. Round 2: `git diff 8ae59d7d8 758092d17`. Round 3: `git diff 758092d17 ca93f51f2` (one test file and docs/DECISIONS.md; nothing under `src`).

## Verdict

- **Item 1 (pages of a list sorted by a time): approve.**
- **Item 2, permissions side: approve.** No row and no field becomes visible that was not; the second round's bound cannot change a page.
- **Item 2, speed: approve.** The slow later page (M1) is repaired and measured. The three test findings of the second round (N1, N2, N3) are repaired in the third; nothing must be repaired before this ships.
- **Item 3 (order 457): approve, no change needed.** The claim holds under a held lock.
- **Frozen contract `docs/contracts/records.md`: approve** clause and reason.
- No test was weakened in any round. The third round changed tests only, and each change makes its test stricter or equally strict.
- Open, all low or notes: N4, N5, N6 (new), L1 to L3, L6.

## Findings and their state

### From round 1

| Id | Finding | State after round 3 |
| --- | --- | --- |
| M1 | Typed table, index lookup ordered by id: later pages slower than main with statistics | **Repaired.** Measured below; faster than main on both storages |
| M2 | `offset 0` does not keep the per-id lookup on the primary key once a record table has a second unconditional index | **Repaired.** Comments and DECISIONS are right; the guarding test now finds every shape I planted (N2) |
| M3 | No test noticed the loss of the index of the time sort | **Repaired.** Red under plant P4 in both layouts (N1) |
| L1 | A typed `numeric` column written by SQL with more digits than a double pages wrongly | Recorded in `autobuild/FINDINGS.md`, code unchanged. Text is accurate |
| L2 | Descending time sorts and `updatedAt` have no index that gives the order | Recorded, accurate |
| L3 | Nothing in `packages/runtime` starts a list again on `invalid_cursor` | Recorded, accurate |
| L4 | DECISIONS called `afterSql` "the only comparison with a cursor" | Corrected, accurate |
| L5 | A hidden typed column could be read from the table unnoticed | **Repaired** by a new test; plant Q9 is red now |
| L6 | The checkout of main carried uncommitted files of the author | Unchanged; no file under `src` differs, so runs there measured main's code |

### New in rounds 2 and 3

**N1 (medium). The new index test failed in the legacy layout. Repaired in round 3.**
- `packages/records/test/list-one-read.test.ts`, "a list sorted by createdAt takes the order from the index, also after a cursor".
- With `RECORDS_TEST_LAYOUT=legacy` it is red: `tenant.records` has no index on `created_at`, so the list must sort.
- `pnpm test:legacy` runs all of `packages/records`.
- Round 2 state: as above. Round 3: the case sets its own tenant to the split layout. The file is green with and without `RECORDS_TEST_LAYOUT=legacy` (27 of 27 each), and plant P4 turns this case red under both.

**N2 (medium, latent). The test "no record table has a second index over all its rows" was too narrow. Repaired in round 3.**
- It does find an index `(tenant_id, invoice_id)` and a unique `(tenant_id, c_text)` on a table named `rt_…`.
- It does not find an unconditional index led by `type_id`. I measured that shape: `(type_id, tenant_id, invoice_id)`, tenant unknown to the statistics, 50,000 rows: the outer lookup took that index, `Rows Removed by Filter: 49999` per id, 3.8 s for a page of 201.
- It does not find any index on a typed table whose name does not start with `rt_`. A type's `table` may be any name the schema check allows.
- It looks only in schema `tenant`; an index made on one partition of `records_v2` (schema `tenant_part`) is not seen. Not planted.
- Round 3: the rule is now "every table with the six system columns of a record, in any schema, partitions included: no index without a condition but the primary key". Planted in one transaction that was rolled back, the test's query found all of: an index led by `type_id` on a table not named `rt_…`, an expression index on an `rt_…` table, an index on one partition only of an own partitioned table, and the unconditional copies that `like … including all` made. It left alone an index with `where deleted_at is null`.
- Today the query sees 35 tables (`tenant.records`, `tenant.records_v2` with 32 partitions, `tenant.rt_sample`) and no such index.
- Limits, by design: a table with only five of the six columns is not looked at (a record table always has all six, `docs/contracts/records.md` §1.1). The floor "more than 34 tables" has to be changed by hand if the number of partitions ever goes down.

**N3 (low). "A workspace that is newer than the statistics" could pass without testing anything. Repaired in round 3; see N6 for what the repair costs.**
- It fails for the reason it names: with the old `r.id in (…)` form it was red twice (126,000 and 8,997,000 rows handled against a limit of 6,000).
- It was never falsely red: green in all 8 runs where the scan statement was sound, one of them beside 35 other files.
- If another ANALYZE of `tenant.rt_sample` lands between the fill and the list, the planner knows the tenant and the case passes whatever the statement. About ten test files run ANALYZE on shared tables, and autovacuum can too. I made that state on purpose (a second ANALYZE after the fill): green on clean code, so no false red from it.
- Its own ANALYZE of the shared table did not disturb the other files in my runs.
- Round 3: the case (now one test for both filters) asserts its premise, and holds a share-update-exclusive lock on `tenant.rt_sample` from its ANALYZE to its last read.
  - The premise is checked for real: with the lock removed and another session's ANALYZE after the fill, the case is red with "the planner does not know the tenant: expected 3000 to be less than 1500".
  - Plant Q5 again: red, 8,997,000 rows handled against a limit of 6,000.

**N4 (low). Wrapping only the comparison with the cursor is noticed by no test, and costs nothing today.** The comparison is a filter in both forms (round 1, L2), so the plan is the same. A later change that makes it an index condition needs its own test.

**N6 (low, new in round 3). The lock of N3 can stall the case if another session asks for a stronger lock on `tenant.rt_sample` meanwhile.**
- `packages/records/test/list-one-read.test.ts`, the `lock table … in share update exclusive mode` in "a workspace that is newer than the statistics".
- No deadlock that PostgreSQL would see, and none found: the lock is held by one migrator connection that does nothing else; the fill and the reads run on other connections and take locks that do not conflict with it.
- Another ANALYZE or VACUUM of the table (three other record suites analyze it) only waits until the case is done, a few seconds. Run beside `index-plan`, `index-plan-statements` and `index-end-to-end` in one process: 4 files, 142 tests green. Autovacuum skips a table it cannot lock.
- The hazard is a third session that asks for a share lock or stronger (`create index`, `alter table`, `truncate`, a migration). It queues behind the case's lock, and the case's own fill and reads queue behind it. The case holds its lock until those return, so nothing moves until the third session gives up. Tried: a session asking for a share lock with a 5 s lock timeout stalled the case for exactly those 5 s; then the case passed (12.9 s in all). A session without a lock timeout would hold it until the case's own statements time out; I did not try that.
- Today nothing does this while tests run: no test or source file alters, indexes, truncates or locks `tenant.rt_sample`; only migration `0004_records.sql` does, and migrations run before the tests with a lock timeout of 5 s.
- Suggestion, not required: give the fill and the reads inside the lock a short statement timeout, so that the case fails fast with a clear error instead of waiting.

**N5 (note). The coordinator's paths for two feed tests are not where the files are.** They are `packages/server/test/isolation/definer-temp-types.test.ts` and `packages/server/test/feed/expire-job.test.ts`.

### Judged in round 2 without a finding

- **M1's bound cannot drop a row.** It is the very text of the cursor condition (`r.id > $n::uuid`), applied to the candidate ids before the lookup, and the same condition still stands in the page's `where`. A candidate it removes would be removed anyway.
  - Ids equal to the cursor: excluded by both, as before.
  - Deleted cursor row: only the value is compared; pages were right.
  - Scoped read: the probe's count and `plan_entries` are taken from the unbounded candidates, so "most entries" is unchanged.
  - Sorted lists: the bound is not used.
- **`index-plan-statements.test.ts` is as strict as before, and stricter in one point.** It still requires the scan's whole condition, order, limit, outer lookup, parameters and index conditions. It now also requires the bound exactly when the order is id alone and the page's condition holds a cursor, with the same parameter.
- **Portal test** (`packages/server/test/portal/records.test.ts`): fails for the reason it names. Red on main in both layouts and under the old millisecond cursor; green on the repair. A false green needs a row whose microseconds end in 000, one in a thousand per row, and several rows would have to.
- **Inbox test** (`packages/server/test/inbox/time-paging.test.ts`): green on main and on the repair, as claimed; it shows no fault and stays green under the old millisecond cursor by design. It guards that time fields still page through the inbox's own cursors.
- **Item 3.** Commit 9e7489da9 moved every call of `feed.expire()` in the four suites to a copy of the scratch template (`packages/db/test/feed-copy.ts`). With a row in all 20 parts of the shared feed and a reader holding them, `feed.expire()` on the shared database was refused (lock timeout) and the four suites were green, 41 of 41.
- **Frozen contract `docs/contracts/records.md`**, Deviations, "§6.4 a time in a cursor": the clause says what the code does (six decimals for every `dateTime` key, rows still milliseconds, three decimals refused). The reason in docs/DECISIONS.md is the fault itself. The hash in `tools/contract-frozen.json` matches and `node tools/checks/frozen.mjs` passes. §1.6 ("written at millisecond precision") is still untrue of what `write.ts` stores; that is recorded as left.

## Plants (each alone, then restored)

Set S = index-plan-statements, index-plan, list-one-read, read-enforcement, scope-index, scope-index-review, via, named-actions, records contract, list-time-paging, access-attributes.

| Round | Plant | Fault | Tests run | Result |
| --- | --- | --- | --- | --- |
| 1 | P1 | Old millisecond cursor back | list-time-paging | Red, 32 of 58 |
| 2 | P1 | Same | portal records, inbox time-paging | Red, 2: portal "pages of a list sorted by a time…" in both layouts. Inbox green, by design |
| 1 | P2 | Tie on id dropped | list-time-paging | Red, 40 of 58 |
| 1 | P2b | Tie on id as `>=` | list-time-paging | Red, 50 of 58 |
| 1 | P3 | Descending not repaired | list-time-paging | Red, 11 |
| 1 | P3b | Ascending not repaired | list-time-paging | Red, 15 |
| 1 | P4 | Index lost: column wrapped in order and comparison | 7 suites, 1,196 tests | Green (M3) |
| 2 | P4 | Same | list-one-read, list-time-paging | Red, 1: "a list sorted by createdAt takes the order from the index…" |
| 2 | P4o | Only the ORDER BY wrapped | same | Red, the same case |
| 2 | P4c | Only the comparison wrapped | same | **Green** (N4) |
| 1 | P5 | Three-decimal cursor accepted | list-time-paging | Red, 4 |
| 1 | Q1 | Read condition after the page | S | Red, 68; read-enforcement and records contract green |
| 1 | Q1 | Same | permissions contract and others | Red, 2: enforce-read "pages hold visible records only…" |
| 1 | Q2 | Read condition dropped from index attempts | S | Red, 54, by an SQL error |
| 1 | Q2b | Read condition made void in index attempts | S and permissions contract | Red, 16; scope-index/leak green |
| 1 | Q3 | Hidden field usable in filter and sort | S | Red, 4 |
| 1 | Q9 | Row columns of the whole type | S | Green (L5) |
| 2 | Q9 | Same | list-one-read | Red, 1: "a hidden field is not read from the table", table storage |
| 1 | Q10 | Q9 and hidden values not removed | S | Red, 12 |
| 1 | Q4 | `r.type_id` dropped from outer lookup | S | Red, 17, text pins only |
| 1 | Q5 | Old `r.id in (…)` scan back | S | Red, 27 |
| 2 | Q5 | Same, twice | list-one-read | Red both times, 13: among them both cases of "a workspace that is newer than the statistics" |
| 1 | Q5b | Candidates joined by `r.id in (…)` | S | Red, 22 |
| 1 | Q6 | `order by 1` removed | S | Red, 28 |
| 1 | Q6b | Candidates sorted descending | S | Red, 50 |
| 1 | Q7 | Each candidate twice | S | Red, 86 |
| 1 | Q8 | Scan's outer order dropped | S | Red, 17, text pins only |
| 2 | M1r | Cursor bound of the candidates removed | list-one-read, index-plan-statements | Red, 2: "a later page of a filter looks up no record of the pages before" (268 loops against 80) |
| 2 | M1x | Bound drops the first candidate after the cursor | list-one-read, statements, index-plan, scope-index, scope-index-review, named-actions, via, permissions contract | Red, 32: index-plan 14, scope-index agreement 14, scope-index-review 4. named-actions green |
| 2 | M2 | Unconditional indexes on an own table, in a transaction that was rolled back | the test's own query | Found `(tenant_id, …)` on `rt_…`; not found: led by `type_id`, table not named `rt_…` (N2) |
| 3 | P4 | Time order wrapped in `date_trunc` (the plant that was green in round 1) | list-one-read, split layout and legacy layout | Red in both, 1 each: "a list sorted by createdAt takes the order from the index, also after a cursor" |
| 3 | Q5 | Old `r.id in (…)` scan back | list-one-read | Red, 12: among them "a workspace that is newer than the statistics" (8,997,000 against 6,000) |
| 3 | M2 | Unconditional indexes on own tables, in a transaction that was rolled back | the test's new query | All found: led by `type_id`, table not named `rt_…`, expression index, one partition only. An index with a condition not reported |
| 3 | T1 | In the test: lock removed, another session analyzes after the fill | "a workspace that is newer than the statistics" | Red, 1: "the planner does not know the tenant: expected 3000 to be less than 1500" |
| 2 | F1 | `change-feed-read` expires the shared database again | change-feed-read, under the held lock | Red, 1: "keeps today's and the last 13 days' rows…", lock timeout |

## Proved by running

Round 1:
- Clean code green: list-time-paging and list-one-read (78 tests); index-plan-statements, index-plan, scope-index, scope-index-review, read-enforcement, via, named-actions (268); records contract, guard, layouts, access-attributes (1,018); permissions contract (831); legacy layout, 18 files (345).
- The new paging test on main: 32 of 58 red, 20 of the 24 "each row once" cases.
- `createdAt asc` page 2 on 50,000 rows uses the created index in both checkouts; review 5.8 ms, main 49.7 ms.
- With statistics, json storage: nothing slower than main (for example no sort 5.5 against 36.8 ms, lookup of 12,000 candidates 23.1 against 63.4 ms).
- Tenant unknown to the statistics, json: review 41 to 47 ms, main 81 to 105 ms.
- Typed table with an extra index `(tenant_id, invoice_id)`, tenant unknown: 4.1 to 5.1 s; main's form 0.79 s; without the index 7.8 ms.
- A typed numeric column with 20 decimals: ascending pages repeat two rows without end, descending gives 2 of 9.
- Hidden fields, cursor contents, hostile cursor values, deleted cursor row: nothing found.

Round 2:
- Clean code at 758092d17, split layout: 36 files, 2,226 tests green (the new and changed tests with all suites of round 1).
- Legacy layout, 11 files: 272 green, 1 red (N1).
- M1 measured again, 50,000 rows, 12,000 candidates, limit 200, with statistics, minimum of 15 runs, two rounds each:

  | Page | Storage | Repair | main |
  | --- | --- | --- | --- |
  | 20 of 60 | typed table | 18.2 / 18.8 ms | 20.1 / 20.7 ms |
  | 20 of 60 | json | 19.1 / 18.7 ms | 24.2 / 24.9 ms |
  | 58 of 60 | typed table | 15.4 / 16.2 ms | 21.9 / 21.1 ms |
  | 58 of 60 | json | 18.8 / 18.1 ms | 32.5 / 31.6 ms |

- The bound against the scan, both storages, read and `export` lists, pages of 7 through the lookup path: the same rows as with `RECORD_INDEX=off`; after deleting the cursor's row the rest was right. The `export` rule I wrote did not narrow the list, so this run shows the action's cursor only, not a narrower rule.
- N2's index led by `type_id`: 3.8 s, on a table of my own, dropped at once.
- Portal test red on main in both layouts; inbox test green on main.
- Item 3: the four feed suites green (41 of 41) while a reader held all parts of the shared feed; `feed.expire()` on the shared database refused before and after the run.
- `node tools/checks/frozen.mjs`: 54 frozen files match.
- Every row of the plant table.
- Left behind after round 2: nothing. Checkout clean, my rows in the shared feed removed and its empty parts empty again, temporary tables dropped, test tenants purged, no process running.

Round 3:
- `packages/records/test/list-one-read.test.ts` on clean code at ca93f51f2: 27 of 27 green in the split layout and with `RECORDS_TEST_LAYOUT=legacy`.
- The same file beside `index-plan`, `index-plan-statements` and `index-end-to-end` in one run: 4 files, 142 tests green.
- A session asking for a share lock on `tenant.rt_sample` (lock timeout 5 s) while the case held its lock: the session gave up after 5,001 ms, the case passed.
- The four round-3 rows of the plant table.
- Left behind: nothing. Checkout clean at ca93f51f2, own tables only inside a rolled-back transaction, no process running.

## Only read

- Callers of `utcText`, `rowColumns`, `afterSql`, `PageRows`: none other affected.
- Other time cursors in `packages/server`, `packages/server-admin`, `packages/db`: about a dozen opened, all carry microseconds or the column's own text. Not exhaustive.
- Server callers of `store.list` with a cursor page within one run or pass a client's cursor through. The new DECISIONS line on readers that loop until no cursor comes back agrees with what I read; I did not test their bounds.
- Commit 9e7489da9 and `feed-copy.ts`; the other callers of the expiry (`sealed-path.test.ts` on its own database `b`, `changes.test.ts` on a copy).
- The texts of L1 to L4 in `autobuild/FINDINGS.md` and docs/DECISIONS.md.
- Scoped reads under the bound: by reading and by the scope-index suites, which are green and went red under plant M1x; no script of mine.
- The `bigint` half of L1.
- Round 3: the changed lines of docs/DECISIONS.md (they agree with what I ran: "up to 8,997,000 rows" is the number I saw). That a waiter without a lock timeout is ended by the case's own statement limits (N6). That no other chain's work alters `tenant.rt_sample` during tests: searched this checkout only.
- Not run in any round: `pnpm verify`, the whole of `pnpm test:legacy`, the slow guard timing test, browser suites.

# The clock left in 2103 (`packages/db/test/id/id.test.ts`): a second reviewer

Reviewed at 6b8aee76d against 059ff2e65, without sight of the work. **Verdict: sound, no blocking finding.** `packages/db/src/id.ts` and `vitest.config.ts` are unchanged; the file still shares its worker.

- Low, left: the added case needs the earlier cases of its file (run alone with `-t` it is red); the file depended on its order before too.
- Low, left: a leak of under 10 minutes passes (the bound is 600,000 ms; 5 minutes ahead stays green, one hour is red).

| Plant | Result |
| --- | --- |
| None, with `staff-access-flow`, seeds 1 to 4 | green, 11 of 11 |
| Test file of 059ff2e65 back | red in `staff-access-flow` with seeds 1, 2, 4; green with 3 (id test second) |
| Leak back, with and without the `not.toBe` line | red in the added case, seeds 1 and 3 |
| Leak back and the added case removed | red in `staff-access-flow` with seed 1; green with 3 |
| Shared generator one hour ahead / five minutes ahead | red / green |
| `id.ts` changed (version digit) | red, so the own instance is the real source |
| An earlier file moves the shared generator to 2050 | green in every order |

Proved by running: the table; typecheck of `packages/db` and lint of the file; 79 files that move a clock, one without an undo (`packages/db/test/dated/uuid7.test.ts`, isolated). Only read: whether the two files that set the clock ahead in a shared worker make an id meanwhile was not checked; `packages/runtime` and `apps/*` were not looked at.

After this review one line changed, by the author and not looked at again: the own instance is loaded with a literal path (`import('../../src/id.ts?own')`) instead of a variable, which the check `no-eval` refuses (K1 was red by it). Run again by the author: `pnpm check`, typecheck, lint, seeds 1 to 4 green, and the leak planted back is red.
