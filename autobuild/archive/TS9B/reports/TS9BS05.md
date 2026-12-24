STATUS: DONE

# TS9BS05 · Answering from stored rows

A plan of the matcher is now read from the stored rows by the statement builder of the live answer (`store/totals-sql.ts`, moved out of `totals.ts`).
`store/rollup/answer.ts` holds `answerFromRollup`, `store/rollup/directory.ts` holds `rollupsOf` and `TOTALS_TRUST_SECONDS`. No request uses them yet (TS9BS06).

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s05` and `... cases s05 legacy`: `ts9b-checks cases s05: ok`, three times each. 63 tests; each expected
  answer is also compared with the live answer of the same store, except the count of 12,345 (written into the stored row) and those of a switched-off rollup.
- `pnpm test packages/records/test`: 93 files passed, 1 skipped; 2,926 tests passed, 4 skipped. The diff of the existing tests removes no line.
- `pnpm test:contract packages/records/test/contract`: 7 files, 979 tests passed. No contract file changed.
- `cases s03`, `s04` (both layouts), run because of the repair below: ok.
- Full `pnpm verify`: green in the third run (`verify: ok in 1846.2 s`, `TS9B-EXIT 0`, 57,754 tests passed, 48 skipped). After it only `autobuild/FINDINGS.md` and this report changed.

Verify: exit 0

The first two full runs each failed on one other test outside this step. Both pass alone, both were known, and both are in `autobuild/FINDINGS.md`:
- Run 1: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff ..." (120 s limit; 40 of 40 pass alone, twice).
- Run 2: `packages/server/test/request-path/request-path.test.ts`, "a locked tenant answers 402 ..." (5 s limit). Alone on an idle machine it takes 4.4 to 4.5 s, so it will fail again under load until its owner repairs it.

**The tests catch faults.** 18 faults were put into the three new files one at a time and taken out again (for example no `bucket > '-infinity'`,
`plan.empty` or a dimension set ignored, no state read after the statement, each guard left out). Each made at least one test fail.

Findings:

**Tests that reached 5 s (`apply-twice:`, `check-row:`): the cause was product code, and it is repaired.** Not a lock, not set-up, not the fixture.
- PostgreSQL compiled (JIT) the statement of `applyRecords` before running it. The primary key index of `totals_rollup_members` keeps its size after
  large rollups are deleted: 21,721 pages for 2 members in `erp_test`. With such statistics each lookup is priced at thousands of times its cost, so the
  statement passed the cost limits for compiling. Measured for 60 records: 1,157 ms, of which 1,133 ms compiling. It depends on the statistics
  of the moment, which is why the next run was fast. Upkeep in production would meet the same after a large rollup was purged.
- Repair: `applyRecords` turns `jit` off for its statement and puts the setting back, as it did for `enable_sort`; `checkRows` and `checkMembers` call the
  existing `readSettings`. Aggregates like those of `checkRows` over 2,000,000 members take the same time without compiling (0.96 s against 0.98 s; 0.69 s both).
- Two new tests per storage prove that none of the three statements is ever compiled, whatever its cost. No timeout raised, no retry, no test changed.

| Test | Before, first run | Before, second run | After, slow state set up again | After, full verify under load |
|---|---|---|---|---|
| `apply-twice:` json | over 5,000 ms (timeout) | 368 ms | 267 and 333 ms | 177 ms |
| `apply-twice:` table | over 5,002 ms (timeout) | 171 ms | 163 and 151 ms | 155 ms |
| `check-row:` json | over 5,009 ms (timeout) | 820 ms | 806 and 825 ms | 2,289 ms |
| `check-row:` table | 2,305 ms | 688 ms | 751 and 648 ms | 3,073 ms |
| `build-no-saving:` | 4,445 ms | 3,874 ms | 4,650 and 4,321 ms | 6,025 ms |

- The slow state was set up with `vacuum (analyze)` on the two tables; before the repair it gave 1,719 ms for `apply-twice:` json, not the full 5 s of the first run.
  That those 5 s were compiling too is concluded from the same statement being seen on the CPU, waiting for no lock.
- `check-row:` still takes 2.3 to 3.1 s in a full verify, against 0.7 to 0.8 s on a quiet machine: 15 faults, each compared twice, in one test. It has room, not much.
- `build-no-saving:` is slow by its size: three builds of 10,000 records, the real limit it proves. It has its own limit of 120 s and never reached it. Left as it is.

## What later steps use

- **TS9BS06:** call `readSettings(tx, { hashGroups: true })` before `answerFromRollup`, as `computeTotals` does; it sets neither settings nor a time limit.
- **TS9BS06:** pass `measures`, `key` and `key2` of `totalsParts` as they are. The plan's groups and measures must be those of the same query.
- **TS9BS06:** `pending: false` means nothing without `trusted`: a cursor of other transaction numbers hides every change (tested).
- `answer.ts` and `directory.ts` are not exported from `@erp/records/rollup-maintenance`: they answer values.

Reused:
- `totalsSql`, the key building and the row mapping of `totals.ts` (moved, not copied); `storedRollups`, `fieldSql`, `readSettings`, `FEED_EPOCH_SQL`, `FEED_HORIZON_SQL`.
- `DEFINITION_COLUMNS` and `definitionOf` (`maintain.ts`) and `pendingSql` (`sync.ts`) were taken out of `storedRollups` and `syncNeeded`, so that `rollupsOf` shares them.
- In the tests: `test/rollup/support.ts`, `matchRollup`, `toConstraints`, `bumpFeedEpoch`, `readPass`.
- No package was searched for: the step is platform-specific.

Deviations:
- **`Key` has one more member, `positions`**: the option positions of a choice. `ord` names a parameter of the live statement, which `answerFromRollup` does not get, so
  the text is bound again. The live statements are byte for byte as before; the key of the totals memory now covers the positions twice, which changes nothing.
- **`checkGroupBy` itself stays in `totals.ts`** with its refusals; what builds the key is `groupKey` in `totals-sql.ts`.
- **Dimension sets** are bound as `$n::text[]::jsonb[]` instead of `$n::jsonb[]`: the same comparison, with JSON texts the driver sends unchanged.
- **Outside "Owns":** `maintain.ts` and `sync.ts` (the repair and the shared pieces above), their tests and `support.ts` (the repair), two lines in `autobuild/FINDINGS.md`.
- **One known limit:** a stored sum keeps the most decimals it ever had, also after that record is gone. A number average could then differ from the live one in
  the last digit of a JavaScript number, but only after a value with more than about 16 decimals. Not tested.

Skipped: none
