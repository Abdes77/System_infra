# Review of T09F closing repair 1 (`20073aa1a`)

No changes needed. No code, test, limit or document was changed, so typecheck, lint, check and the full `pnpm verify` were not run again. No frozen contract file is in the change.

## Problems found

| # | Severity | What | Done |
| --- | --- | --- | --- |
| 1 | Medium, not of this change | `packages/db/test/migrate/online.test.ts`, "loads the step files of packages/db/online in order", goes over its 5 s limit when the CPUs are busy: it failed in 7 of 12 busy runs (5.2 to 6.3 s; 2.1 to 4.9 s when it passed; at most 1.7 s on a quiet machine). It loads every online step through `tsImport`, one after another. The builder named it as slow, but did not see it fail. It can turn a slow GitHub run red. | Not changed: this commit touches neither the test nor `packages/db/src/online.ts`. It has no line in `autobuild/FINDINGS.md`; the coordinator should add one. The limit must not be raised. |
| 2 | Low, older than this change | A drop that waits for another session's build can remove an index that became valid during the wait; the migrator then builds it again. For that time the index is missing. It needs someone building the same index by hand during `db:migrate` (runners exclude each other by the advisory lock). The end state is right, and the repair makes it rarer, because every attempt looks again. | Left. `drop index concurrently` cannot be tied to a condition, and a plain drop would block the table's readers and writers. |
| 3 | Low, older than this change | A file with `if not exists` whose index name is taken by an index of another table in the schema is recorded, because `if not exists` skips it. This is a mistake in the file, not a race. | Left. |

## What was checked

- **Never ends, or hides an error:** the loop and its count (5 retries) are unchanged, and the last error is thrown. Every retry is logged with its message. `IndexNotValidError` counts as one of the same attempts.
- **Recorded without a valid index:** the second look runs before the record is written. Taking it out turns the third new case red.
- **Version:** I played the race on real PostgreSQL 17.12 and 18.7 servers (npm binaries, in a temporary folder, removed). Both give `XX000`, `simple_heap_update`, `tuple concurrently updated`, as 16.16 does. On each, 80 runs of `migrate()` against another session's real build of the same index (commit slowed by 60 ms): 0 runs failed, 80 valid indexes, the error retried 61 times (17) and 63 times (18), deadlocks retried 59 times on each. This closes the builder's "measured on PostgreSQL 16 only".
- **Language:** not tested, because no server here has message translations (only the C locales, no `.mo` files), and the PostgreSQL source could not be read from this session. From my knowledge of the source: the error is raised with `elog`, whose text is never translated. If it were, the run would end with the error as before the repair; nothing would be recorded wrongly.
- **Pooler:** pooler URLs are refused before connecting. Neon was not tested.
- **Transaction files:** they can now be repeated for this error too. That is safe: the error comes before the commit, so the file is rolled back whole, its record included.
- **Other no-transaction files:** they were already repeated for lock timeouts and deadlocks. The two without `if not exists` (`1100`, `1101`) still end with an error on the second attempt when an invalid index is left, and `docs/RUNBOOK.md` says how to recover.
- **Online steps:** `online.ts` does not use `isTransient`; nothing changed for them.
- **The new tests catch a broken repair.** Four breaks, each put back afterwards: no retry of the race (3 cases red), no second look (1), routine only (1), message only (1).
- **`leak.test.ts` F3-17:** every check is still there, over the same three secrets, six modes and all sinks. Run without the three cases before it, the last case fails at its control, so it cannot pass empty. The cases depend on their order; no script shuffles them.
- **`import-schedules-preview.test.ts` F7a-05:** the same tables, the same tenant filter and the same comparison, in one statement, plus a check that every table gave a row.

## Runs

| Command | Result |
| --- | --- |
| `vitest run packages/db/test/migrate`, 5 times, quiet | exit 0 each, 54 of 54 |
| the same, 6 times, 8 busy loops on 4 CPUs | 2 exit 0; 4 exit 1, each only problem 1 |
| the same, 6 times, 4 busy loops | 3 exit 0; 3 exit 1, each only problem 1 |
| the two server test files, once | 15 of 15; the changed cases took 0.1 to 0.5 s |

The four new cases passed in all 17 runs. Timed in 11 of the 12 busy runs, the slowest took 0.38 s of its 5 s. They wait for who blocks whom, not for a time.

Verdict: OK
