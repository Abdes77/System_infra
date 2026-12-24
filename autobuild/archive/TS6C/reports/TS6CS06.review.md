# TS6CS06 · Review

One problem found and fixed; no code outside a test was changed.

## Found

1. **Missing test (minor).** The brief requires that `pnpm jobs:rebuild` does not lose its own touch. The step made
   the command call `endTenantPools()`, but nothing proved it: the report says it was run once on a tenant without pointers.
   Added a case to `packages/db/test/registry/touch.test.ts`: it runs the real command in a child process against a
   dedicated database with an unprocessed event and expects `touched_at` to be set. With the call taken out of
   `tools/jobs/rebuild.ts` the case fails (`touched_at` stays null); with it, it passes.

## The brief's questions

- **Can the touch delay, fail or reorder a write?** No path found. `noteWrite` runs after `sql.begin` has resolved, is not
  awaited, catches everything, and starts its work in a later turn of the event loop. No statement was added to the transaction.
  It is called in `transactionOn`, so it names the database really used, also after the one retry; a rollback never reaches it.
- **Can it hold the platform pool?** At most two touches run at once per process and platform URL; each is cancelled after
  5 s. The first list read of a role is not counted in those two and has no limit of its own, but it is one shared, cached call.
- **The new function:** definer rules kept (`pg_temp` last, qualified types), `EXECUTE` for `erp_client` and `erp_admin` only,
  one column of one `dedicated` row, no answer about the row. What a false call can do is in the threat model (`CF-TS6C-2`).
- `after-answer.ts`: same lookup and same behaviour as before.

## Not fixed, for later steps

- `touchDatabase` never rejects; a failure is only the log line. TS6CS09b relies on it for its hand-overs and must not read
  "resolved" as "noted".
- The K4 row of this step shows p50 1239 ms and p95 6274 ms (27 and 1558 ms in the row before). Its target (0 failed) is met,
  and a row of 21 December, before this step, shows p50 1955 ms. I did not look into the cause and did not run K4.
- The builder's one `db.touch_failed` line with code 55000 did not come back in my runs; its cause is not established.

## Changed frozen contract files

- `docs/contracts/tenancy.md`: §3, one new row `database_touch(database_id text)`, the clause the brief names. The row matches
  the migration. The record line and the hash are in place. Not changed by this review.

## Commands run

- `node autobuild/steps/ts6c-checks.mjs` `cases`, `migrations`, `contract` and `report` for TS6CS06: ok (`cases` again after the
  new test: 0.9 s of 8 s).
- `pnpm db:migrate` twice, `--target multi`, `--target split`: exit 0.
- `pnpm test:contract packages/db/test/contract`: 7 files, 1,520 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- Vitest on `packages/db/test`, `packages/server/test/auth`, `packages/server/test/portal`, two isolation files
  (`registry-worker`, `client-functions`), `tools/jobs` and `packages/jobs/test/rebuild.test.ts`: 177 files, 3,755 tests passed.
- Not run: the full `pnpm verify` (common file, section 4), the rest of `packages/server/test`, the whole K1 folder, and the K1
  and K4 gates.

Rule 7: no copied file in this step.
