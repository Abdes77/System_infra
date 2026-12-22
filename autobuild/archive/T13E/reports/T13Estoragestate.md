STATUS: DONE

Closing repair of the test that failed GitHub's `verify` on pull request 109 (run 50999518387):
`packages/db/test/storage-state.test.ts`, "currentTenantStorage throws outside a tenant transaction and
once it has ended", line 168.

## Cause: a race in the test; the product is right

- In `packages/db/src/tenant-db.ts` the scope is marked ended when `sql.begin` has settled (after the
  commit or rollback) or when the deadline passes. Until then `currentTenantStorage()` rightly gives the
  state. `commitChange` still writes the audit row, the outbox row and its pointer, the change feed and
  the commit after `apply`.
- The test started a 30 ms timer inside `apply`; if the rest takes longer, the timer reads the state
  inside the running transaction.
- Reproduced with a temporary 60 ms wait before the commit in `tenant-db.ts` (removed):
  - only writes delayed: `expected { records: 'copying' } to be an instance of Error` at line 168, the
    very failure of GitHub;
  - every transaction delayed: the late read after a read fails too (line 158), and so does the case
    "a transaction of another tenant started inside one ..." (line 229, `{ records: 'split' }`).
- With the same 60 ms delay the repaired tests pass (8 of 8 in that describe block): once the call has
  settled the state is gone, however late the commit.

GitHub's own timing was not measured; the cause is inferred from the identical failure under the delay.

## Change

- New helper `lateRead()` in the test file: called inside the transaction, it attaches a `.then` there
  (so the read keeps the async context captured inside) that reads from a timer after the test calls
  `release()`. The test does that only after the transaction's call has settled.
- Used for the three late reads (read, write, failed read) and for the inner read of the other-tenant
  case, which had the same race; that one is released while the outer transaction is still open.
- The file's other timers (a poll for a waiting lock, its 4 s limit, a 150 ms wait while a lock is held)
  do not read the state after a transaction and were left alone.
- No assertion removed, no timeout raised, no product code changed.
- One line each at the end of `autobuild/FINDINGS.md` and `docs/DECISIONS.md` (T13E section).

## Still fails when the product does not end the state

Temporary switch in `tenant-db.ts` that keeps `scope.ended` false (removed), describe block run each time:

| state not ended for | result |
|---|---|
| nothing (control) | 8 passed |
| every transaction | 2 failed: the read (line 172) and the inner read (line 246) |
| writes only | 1 failed: the late read after the write (line 183) |
| failed transactions only | 1 failed: the late read after the failure (line 191) |

## Commands

- `npx vitest run packages/db/test/storage-state.test.ts`, ten times: exit 0 each, 28 passed each.
- `pnpm lint`: exit 0 (93 warnings and 38 infos in the repository; `biome check` of the changed file
  alone reports none).
- `pnpm check`: exit 0, every check ok.
- `pnpm typecheck` in `packages/db`: exit 0. Its `tsconfig.json` covers `src` and `online`, not `test`, so
  the changed test file was also type-checked with a temporary config (removed): exit 0.
- `git diff packages/db/src`: empty.

The full `pnpm verify` was not run, as the brief says. Nothing was committed or pushed.

Deviations: none.
Skipped: none.
