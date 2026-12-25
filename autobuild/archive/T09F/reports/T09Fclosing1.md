STATUS: DONE

# T09F closing repair 1: `tuple concurrently updated` in `pnpm db:migrate`

## The fault

`create index concurrently` gives its session lock on the table back just before it commits `indisvalid`. A `drop index concurrently` that waited for that lock then meets the uncommitted row of `pg_index`, and once the build commits PostgreSQL answers with an internal error. As postgres.js gives it: code `XX000`, routine `simple_heap_update`, message `tuple concurrently updated`. `isTransient` did not know it, so the run ended. In the failing case the migrator first loses a deadlock (40P01, retried), and its second attempt can land in that gap.

## Reproduction (PostgreSQL 16.16, scratch scripts, removed)

| What | Before | After |
| --- | --- | --- |
| The case as the test plays it, 55 times | 0 failed (all 55 retried a deadlock) | not repeated |
| `migrate()` started 0 to 100 ms before the table's writer lets go, the other session's commit slowed (`commit_delay` 60 ms), 240 runs | 98 ended with XX000 | 0 ended with an error; XX000 retried 134 times; 240 valid indexes |
| The new cases, old code, 3 runs | 4 of 4 fail each time | pass |

The migrator's statements were also run against another session that builds, drops, drops and builds, reindexes, drops plainly, or drops the table, with busy CPUs and slowed commits. Errors seen: at the drop XX000 as above and 40P01 (already retried); at the create 40P01, and 42P01 when the table itself is gone (rightly ends the run). Not seen: 42704, 42P07, "could not open relation with OID". `simple_heap_delete` was not seen either; it is accepted because it is the same conflict on a deleted row.

A second fault of the same race gave no error at all. When another session begins its build between the migrator's drop and its create and then fails, `if not exists` skips the invalid index and the file was recorded (10 of 15 tries of the two statements alone).

`maintainParts` and `db:online` do not use `applyFile` or `isTransient`, so they are unchanged.

## The repair (`packages/db/src/migrate.ts`)

- `isTransient` accepts XX000 only from `simple_heap_update` or `simple_heap_delete` with the message `tuple concurrently updated` or `tuple concurrently deleted`. The message is needed as well, because the same routine says `tuple already updated by self`, which a retry cannot mend; internal messages are not translated. Retries and pauses are unchanged.
- Each attempt looks again: an index that became valid is kept, one still invalid is dropped and built.
- After the statement the index is looked at once more; if it is there and invalid, `IndexNotValidError` makes it one more attempt, not a record.
- Avoiding the race was tried and not taken. With the table lock taken before the look, XX000 still came in 14 of 104 tries, because the lock is free before the commit. `pg_stat_progress_create_index` was not tried: a look before the drop leaves the same gap, and it hides other roles' details. The retry needs no extra rights.
- Measured on PostgreSQL 16 only. That 17, 18 and Neon behave the same is my knowledge of the source, not a test.

Left as it was: a drop that waits for a live build can still deadlock with it, and PostgreSQL may end the other session's build (7 of 240 runs after, 24 before), or the drop can remove an index that became valid during the wait and build it again. The end state is right in both.

## Tests

`packages/db/test/migrate/invalid-index.test.ts`, four new cases, stepped by who waits for whom, not by timing: the row changes under the drop and the index is now valid (kept, same oid) or still invalid (built again); another session's failed build between drop and create is not recorded; another XX000 is not retried (unit, and one raised by the server with the same words). No existing case was changed.

## Point 4: rounds

Five rounds of all listed files (29 files, 440 cases), rounds 4 and 5 with four `node -e` loops: all exit 0, no case failed. Then ten rounds of the three changed test files with busy CPUs: all exit 0, slowest case 1.16 s.

Over 40 % of the limit (rounds 1 to 5, ms):

| Case | Times | Limit | Done |
| --- | --- | --- | --- |
| `import-schedules-preview.test.ts` F7a-05 "the cells as the import would read them" | 2556, 2782, 2371, 3116, 2853 | 5 s | opened a session per table, twice; now one statement counts the same tables: 0.2 s alone |
| `datasources/leak.test.ts` F3-17 | 2124, 1656, 1822, 1866, 2020 | 5 s | one case per secret and one that searches, same checks: at most 0.69 s busy |
| `db/test/migrate/online.test.ts` "loads the step files" | 2876, 1660, 1472, 2493, 2385 | 5 s | not of this track (it loads every online step of main); named only |

Slowest in all, far under their limits: `once.test.ts` F8-17 32.6 s of 300 s; `match.test.ts` F6-05 (crashes) 31.9 s of 240 s; `import-schedules/leak.test.ts` F9-06 6.7 s of 120 s.

## Commands

| Command | Exit |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 |
| the rounds above | 0 |
| `pnpm verify`, run 1 | none: the container was restarted after 333 s |
| `pnpm verify`, run 2 | 1, after 2,177.5 s |
| `pnpm verify`, run 3 | none: the container was restarted after 262 s |
| `pnpm verify`, run 4, `erp_test` made anew | 0 (62,722 passed, 48 skipped) |

Run 2 was red on two suites outside this track, both already in `autobuild/FINDINGS.md`: `packages/server/test/inbox/ai/kpi.test.ts` KINB9 (2 `inbox.reply` jobs, expected 10) and `tools/kpi/test/kpi.test.ts` "runSuite" (its `beforeAll` over 10 s). Both passed twice right after, run by themselves. That run used the database the killed run 1 left behind; whether that was the cause is not shown. Nothing was changed for them, and they can turn GitHub's run red again.

Verify: exit 0 in 1953.1 s

Deviations: the look after the statement and the cheaper F7a-05 and F3-17 go beyond the reported error; reasons above and in `docs/DECISIONS.md`. The point 5 line is in `autobuild/FINDINGS.md`. Rule 14 did not apply (no generic piece). No screen was built or left out.

Skipped: none.
