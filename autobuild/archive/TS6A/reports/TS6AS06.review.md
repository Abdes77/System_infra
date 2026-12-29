# TS6AS06 review: the tenant transaction calls `hosting.enter`, with the retry

Reviewed: `git diff 2c092eb4..eeeb29c0`, the whole route of a tenant transaction in
packages/db/src/tenant-db.ts (`inTenantTransaction` → `onDatabase` → `transactionOn`), the four error
classes in packages/db/src/contract.ts, migration 3001 (`hosting.enter`), the two new test files, the
§4.1 sentence and the record line.

## Findings

1. **SHOULD (correctness, fixed by the earlier review and kept): any refusal was retried, including one that did not come from this attempt's `enter` statement.**
   `inTenantTransaction` retried on any `TenantMovedError` / `TenantNotHostedError` that came out of
   `onDatabase`. That includes a refusal thrown by the caller's function, for example a nested
   transaction's refusal passed up through `fn`. In that case the function had already run, and the
   retry would run it a second time on the new database. That breaks the brief's "the caller's
   function runs at most once per attempt and never after a refusal".
   Fix (packages/db/src/tenant-db.ts): each attempt gets its own `Entered` holder, and the `entering`
   wrapper records in it the refusal of that attempt's own `enter` statement. The error is retried only
   when it is that same object (`failure === entered.refusal`). The second attempt gets a fresh holder.
   The auth-failure retry of `onDatabase` passes the same holder on, which is correct: it happens
   before `begin`, so neither `enter` nor `fn` has run.
   Test: packages/db/test/hosting/retry.test.ts, "a refusal that reaches the transaction from its
   function is thrown, the function never runs twice". The route changes while the function runs and
   the function throws a `TenantMovedError`. The test checks that this error is thrown, the function
   ran once and there was no lookup.

2. **Gate failure after the earlier review (not a defect in this step's code; nothing changed for it).**
   `pnpm test:split` failed twice in the gate. Each run had one test timeout, in a different file each
   time: server-admin `templates.test.ts` (5 s) and server `online/0300_record_versions.test.ts` (5 s).
   Neither touches the code changed by this step or by the review. I ran the whole suite three more
   times:
   - Run 1 failed with three other timeouts: `restore/functions.test.ts` (5 s), and `beforeAll` hooks of
     `isolation-probe.test.ts` and `resolve-tenant-domain.test.ts` (10 s).
   - Runs 2 and 3 passed (909 passed, 16 skipped).

   The failing tests pass in isolation (2 files, 6 s). In every failed run, all failures land at the
   same moment: right after tools/kpi/test/kpi.test.ts starts its nested Vitest process (its global
   setup, `pnpm db:migrate` twice, prunes). That points to a short load spike on this 4-CPU machine, not
   to a lock taken by this step:
   - `resolve-tenant-domain`'s hook makes no app-role tenant transaction at all, so it never calls
     `hosting.enter`.
   - A watcher sampled `pg_stat_activity` every 0.5 s during run 3 (passing). It recorded every client
     query running over 1.5 s and found only one wait: an existing purge waiting on a test's deliberate
     row lock.
   - The nested setup run beside a read loop on a fresh tenant gave at most 15 ms over 1,855 reads.
   - `hosting.tenants` in `erp_test_tenant` holds 2,106 rows (496 kB).

   I did not change the unrelated tests: raising their timeouts would loosen them, and they belong to
   other steps.
   **Worth watching:** before this step, none of about 17 full runs had a timeout. The step adds a
   small per-transaction cost in the database (the security-definer plpgsql call), with no extra round
   trip. Suite time went from 618–662 s to 658–711 s, which may have thinned the margin of tests that
   already run close to 5 s under load. If the gate keeps failing on timeouts that land on the nested
   KPI run, the fix belongs to that test's load (kpi.test.ts runs a whole nested Vitest with
   `spawnSync`), not to this step.

## Checked, no change needed

- The hosting call comes before any read of tenant rows and before `fn`, in both modes.
  - A read: `select set_config('app.tenant_id', $1, true), hosting.enter($1::uuid, $2, false)` is its
    first statement; the storage state follows.
  - A write: the first statement sets the tenant and the limits; the second is
    `select hosting.enter($1::uuid, $2, true), pg_advisory_xact_lock_shared(…records…)`; the storage
    state is read in the third. So the statement timeout is armed before the hosting lock wait and
    before the records lock wait.
- `$2` is the `databaseId` the attempt was routed by; on a retry it is the new id.
- The retry cannot loop: there is one lookup after `forgetDatabaseId`, the refusal is thrown when the
  id is unchanged, and the second `onDatabase` is never wrapped again.
- `TenantMovingError` and `DatabaseMismatchError` are never retried.
- Only failures of the `enter` statement are mapped (`hostingRefusal` is called only in `entering`).
  The caller's own `raise exception 'TENANT_MOVED'` stays the driver's P0001 error (tested in
  transaction.test.ts).
- `forgetDatabaseId` drops the cache entry only while it still names the refused id.
- The migrator skips `enter`. The limits, the idle backstop and the records lock behave as before.
- KDB1: packages/db/test/hosting/round-trips.test.ts is unchanged and passes, so the statement count
  is unchanged.
- No duplicate implementation:
  - The lookup reuses `databaseIdOf` / `tenant_runtime`.
  - The pools reuse `openTenantPool`.
  - The errors are new classes, and there were none like them before.
- Tests are honest:
  - transaction.test.ts sets states with `hosting.set_state` for its own tenant only and covers all
    of the following:
    - `read_only`: reads pass and writes reject with `TenantMovingError`, with no lookup;
    - `incoming` and `restored`: reads and writes reject with `TenantNotHostedError`, after one lookup;
    - `moved`: `TenantMovedError` with `movedTo`;
    - the migrator passes in every state;
    - the lazy `active` row appears at the first app-role write;
    - `DatabaseMismatchError` on its own copies of the platform and tenant databases, which are
      dropped in `afterAll`.
  - retry.test.ts runs on target `multi` and checks reaching `b` after one refusal for both roles,
    reads and writes, and that the function runs once.
- §4.1 wording: the added sentence matches the code (statement placement, the four errors, one
  retry, the migrator does not call it). The contract record line in docs/DECISIONS.md names the
  clause and the reason, and points to this report.
- Security: the error messages carry ids only, never a URL (asserted for the mismatch error). No SQL
  is built from data: the ids are parameters.
- No copied files, so nothing is owed in THIRD_PARTY.md.

## Frozen contract files changed by the step

- /home/user/System_infra/docs/contracts/tenancy.md (§4.1, one appended sentence block; hash
  recorded in tools/contract-frozen.json and in the CONTRACT line of docs/DECISIONS.md)

Not changed: packages/db/test/contract/**, packages/db/test/hosting/round-trips.test.ts,
enter.test.ts, catalog.test.ts, packages/db/migrations/** (checked with `git diff --quiet` against
2c092eb4).

## Commands run

- `pnpm test packages/db/test/hosting packages/db/test/tenant packages/db/test/registry packages/db/test/tx-limit.test.ts packages/db/test/write-path`: 22 files, 212 tests passed.
- `pnpm test:contract packages/db/test/contract`: 7 files, 1501 tests passed.
- `node autobuild/steps/ts6a-checks.mjs contract TS6AS06`: `ts6a-checks contract: ok`, exit 0.
- `pnpm test:split`, three full runs:
  - run 1 failed with three unrelated load timeouts (described above);
  - runs 2 and 3 passed (909 passed, 16 skipped).
- `pnpm verify`: exit 0 (908 passed, 17 skipped).
