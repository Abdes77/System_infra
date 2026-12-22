APPROVED

Independent review of the uncommitted change to `packages/db/test/storage-state.test.ts`
(GitHub run 50999518387). No changes needed; nothing was edited by the reviewer.

## What was judged

- **Async context.** `lateRead()` is called inside `fn` / `apply`, and its `.then` is attached there, so
  the read runs in that context although `release()` is called outside. Proved: with the state not
  ended, each late read gives the inner transaction's own value, which no other context could give.
- **Only after the end.** The read needs `release()`, which each test calls after awaiting the
  transaction's call. `inTenantTransaction` sets `scope.ended` in its `finally`, before that call
  settles. The inner read is released after B's call has settled and while A's is still open.
- **Assertions.** All are still there, unchanged in kind. If `lateRead()` were never reached, the value is
  `undefined` and `toBeInstanceOf(Error)` fails. The read now comes right after the end, not up to 30 ms
  later, so it is stricter about when the state ends.
- **The race.** Gone: the order no longer depends on any duration.

## Runs (temporary edits of `tenant-db.ts`, restored; `git diff packages/db/src` is empty)

The describe block "the storage state of a tenant transaction", 8 tests:

| product | test | result |
|---|---|---|
| state kept after every transaction | new | 2 failed (lines 172, 246) |
| kept after successful reads only | new | 2 failed (lines 172, 246) |
| kept after writes only | new | 1 failed (line 183) |
| kept after failed transactions only | new | 1 failed (line 191) |
| an ended inner transaction falls back to the outer state | new | 1 failed (line 246) |
| every transaction held open 60 ms before its end | old | 2 failed (lines 158, 229) |
| only writes held open 60 ms | old | 1 failed (line 168, as on GitHub) |
| every transaction held open 60 ms, and 300 ms | new | 8 passed, both |
| only writes held open 60 ms | new | 8 passed |

Unmodified product, whole file, four runs: 28 passed each. `biome check` of the file: clean.

## Documents

The lines added to `autobuild/FINDINGS.md` and `docs/DECISIONS.md` are true. The log of GitHub's `verify`
job shows this one test failing at line 168 with `{ records: 'copying' }`. That the commit was slow there
is inferred from the identical failure under the delay, as the builder's report says; the log does not
show the timing.

Not run: the full `pnpm verify`, as the task says. No frozen contract file was changed.
