STATUS: DONE

## Built

- `packages/server/test/hosting/app-during-move.test.ts`: 14 cases on one move from `main` to `b`, one `runMove` from
  `scheduled` to `switched`. The run is held twice: right after the deals' table was copied (so what is saved then has to
  come over by the catch-up) and in the window at `verification`.
- `packages/db/test/copy/kit.ts`: `secondTenantDatabase(name)`. Called at the top level of a file, it answers a function
  for its `beforeAll`, which makes `b` (own id, a worker seen just now), registers it in the platform database of the
  environment and answers `{ b, env }`; `env` goes through `vi.stubEnv` and holds the dispatcher's two URLs as well. The
  database is dropped after the file.
- One defect found and repaired: `packages/server/src/feed/since.ts` (below).
- Two lines in `docs/DECISIONS.md`.

Searched and used (rule 14): nothing to search, the step is platform-specific. Existing helpers are used: `crmWorkspace`,
`scratchDatabases`, `reportingStandInEnv`, `runJobsUntilIdle`, `startRollup`, `syncTotals`.

## The defect

After the switch every screen could load its lists twice; the plan promises once. For up to 2 s (`HOST_CACHE_MS`) a
request still has the old database id, while its read already runs in the new database. `changes.since` then answered
`reset` with a cursor that named the old database, so the next poll reset again. Now a reset for another epoch asks
`tenant_runtime` which database the tenant is in and names that one. No other poll asks anything more. Its case is "the
old cursor answers reset, once, and the next poll works"; it was red before the repair (`reset: true` at the second poll).

## Done when

1. `pnpm test packages/server/test/hosting packages/db/test/copy packages/server/test/feed`: exit 0,
   `Test Files 37 passed (37)`, `Tests 789 passed (789)`. After it one unused option was taken out of the new test file;
   that file alone passed again (`Tests 14 passed (14)`), and the full verify below ran after that. One move in the file.
   The slowest case of the new file took 279 ms in the full verify; what waits for the feed's horizon is in hooks.

   | Case | ms in the full verify |
   | --- | --- |
   | while it copies: saving and reading work (also an incoming call, 202; the move is `copying`) | 156 |
   | window: create and update answer `TENANT_MOVING`, 503, `Retry-After: 30` | 56 |
   | window: list, record, totals, report and `hosting.notice` answer | 114 |
   | window: a member signs in, and the new session reads | 60 |
   | window: a signed call to a workflow's address gets 503 with `Retry-After` | 11 |
   | window: another workspace saves | 71 |
   | after: the old cursor answers `reset`, the next poll does not | 35 |
   | after: same rows, record and totals; the totals have no `computedAt`; the definition is `live`, epoch 1, no stored rows | 69 |
   | after: the report with `{ copy: 'reporting' }` gives the same totals; it ran on the copy (`tx.source`), in `b` | 37 |
   | after: the old session answers `me.get`; the notice is null | 29 |
   | after: saving works, in `b` | 89 |
   | after: an event written before the window has run once | 279 |
   | after: the next poll names the record saved since | 0 (waits in the hook) |
   | after `totals.sync`: the same totals, with `computedAt`, from a new `live` rollup of epoch 2 | 22 |

   The event was in the queues of both databases: one run ended `done`, the other `skipped`; a second drain ran nothing.
2. typecheck, lint, check and all tests, the full `pnpm verify` after the last change:
   `Test Files 2399 passed | 34 skipped (2433)`, `Tests 97652 passed | 63 skipped (97715)`.

Verify: exit 0
Verify time: 2054 s

Before this report `ps -ef | grep -c "[v]itest"` printed 0, and no database `erp_ts6d_*` was left.

## Findings:

- One full verify ran to its end, and it passed. An earlier one was stopped by me after 10 s (exit 143), to take the unused
  option out first; it proves nothing.
- For up to 2 s after the switch, a poll whose cursor is younger than the last change can still be answered "nothing
  changed" from the memory of the old database. Read from the code, not tested. The poll after it (15 s later) resets, so
  nothing is lost; left as it is.

Deviations:

- "The run's `main`" is a scratch database of this file, platform and `main` in one, which the file's environment names;
  the brief reads as the shared test database. There, a move in a working state makes the owner tools of other test files
  refuse (`pnpm db:online`, generated migrations), the reason TS6DS10b's tests have a database of their own too.
- `secondTenantDatabase()` therefore throws when the environment names a shared platform database. TS6DS12 uses it: its
  file has to stub a platform and `main` of its own first (as this file's `beforeAll` does), with B and C made there, not
  in the shared world.
- The report is read through the store that `accessFor` builds on the reporting handle: no report procedure of the API
  reads with that option today, only `records.exportCsv` does, and that one also writes.
- `totals.sync` is run by calling `syncTotals`, not through the queue, whose loop waits between its runs.
- `packages/server/src/feed/since.ts` is code of part 6, not of this track; the repair is there because the defect is.

Skipped: none.
