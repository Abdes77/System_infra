STATUS: DONE

Verify: exit 0
Verify time: 1926 s

Second attempt. The patch of the first attempt was applied, read against the Outcome and kept without a change. New in
this attempt: the repair in `tools/db/prune-test-tenants.mjs` and its test `tools/db/prune-load.test.ts`.

## Done when

- **Grants.** `pnpm db:setup` twice: `db:setup ok: 5 roles, 5 databases` both times; then `node tools/db/ensure.mjs`:
  `db ok`, exit 0. In the cluster: `erp_migrator` holds `SET` on `session_replication_role` and `pg_read_all_stats`;
  `erp_client`, `erp_admin`, `erp_dispatch` hold neither. Test: "only the migrator may set replica mode and sees what
  other roles do" (`session.test.ts`). By hand, not in a test: I revoked each grant in the local cluster, one at a
  time, and `ensure.mjs` named the missing one, ran `db:setup` and ended `db ok`.
- **The tests of the step.** One run of `pnpm test packages/db/test/copy
  packages/db/test/write-path/exports.test.ts tools/db/prune-load.test.ts tools/db/prune-test-tenants.test.ts
  tools/db/global-setup.test.ts tools/kpi/test/kpi.test.ts`: `Test Files 8 passed (8), Tests 135 passed (135)`.
  - `session.test.ts`: the settings inside both transactions and none left after them; a write in `readTenant` refused
    (`25006`); a trigger and a foreign key that fire in a plain transaction and not in `writeTenant`; a forged row of
    B refused with `42501` and nothing written.
  - `preflight.test.ts`: each of the 11 codes with a planted cause, none without.
  - Slowest case of the new tests in the full verify: 0.6 s.
- **`exports.test.ts` unchanged.** Passes in the same run.
- **`tools/db/prune-load.test.ts`.** Both calls delete nothing and never call the spy. Checked against two broken
  versions, since put back: loading before the lock fails both cases, loading after the lock but before the list of
  tenants fails the second.
- **The three protected test files** pass; `git diff` of every protected file is empty.
- **The time of the hook**, measured with the script of the brief, in ms:

| | Run 1 | Run 2 | Run 3 | Median | After / before |
| --- | --- | --- | --- | --- | --- |
| Alone, before | 7696 | 8227 | 7529 | 7696 | |
| Alone, after | 2793 | 3103 | 3237 | 3103 | 40 % (limit 67 %, and 5 s) |
| Beside the suites, before | 12297 | 12543 | 13361 | 12543 | |
| Beside the suites, after | 5126 | 6107 | 5198 | 5198 | 41 % (limit 67 %, and 7 s) |

  No reading after the repair reaches 10 s. The suites beside it were still running after the last reading, both times.
  In the full verify the whole file `kpi.test.ts` took 4.0 s.
- **Typecheck, lint, check** pass, alone and in the verify. The full verify: `Test Files 1501 passed | 26 skipped
  (1527)`, `Tests 57624 passed | 48 skipped (57672)`, `verify: ok in 1926.1 s`. One run, no second one needed.

## What the reviewer should know

The repair:

- `deleteLocked` loads `delete.ts` once, when the first group of tenants is not empty. That is after the guard and
  under the lock. Order, cutoffs, counts, messages and limits are as before.
- The clock of the time limit starts when that load is done, as before (the load was then outside `deleteLocked`). So
  the 55 s of the setup are still 55 s of deleting, and the clock is read as often as before.
- When the load itself fails, the error now comes only if there is a tenant to delete, and under the lock, which the
  end of the connection releases.
- `deleteJobRows` and the comment above `deleteClosedTestTenants` are untouched, so `loadDelete` is described at the
  option itself.

The code of the first attempt:

- `session.ts` checks before each commit that the transaction is still open and still the tenant's. Without it a
  failed statement whose error `fn` swallowed would end in a silent rollback, and a connection lost and reopened in
  the middle would give empty reads. The runner given to `fn` refuses any statement after the end.
- The known gap stays with TS6DS07a: a connection lost between that check and the `commit`, on a driver that reconnects.
- `databaseRefusals` answers one entry per code, with every place in `detail` and the first five in `message`.
- A role already named by `replica_refused` or `stats_refused` may not be able to read some tables; those are left
  out. For any other role such a read throws.
- `kit.ts`: lanes take a JSON value as `$1::text::jsonb`.

DECISIONS: TS6DS03a: `databaseRefusals` gives one refusal per code with all places in `detail`, so a caller can show the codes and still list everything.
DECISIONS: TS6DS03a: `storage_copying` looks at the source only; the target's state row is a copy the next catch-up round corrects, and refusing on it would block a resumed move.
DECISIONS: TS6DS03a: a table that exists on one side only is `policy_missing`, not also `columns_differ`; a column generated on one side only counts as another type.
DECISIONS: TS6DS03a: `storage_default_differs` compares every key of `storage.defaults`, not only `records`, because another track may add a key.
DECISIONS: TS6DS03a: the global setup of the tests loads the product's tenant delete (`packages/server-admin/src/procedures/delete.ts`, most of the server's code) only when it holds the delete lock and has a closed tenant to delete, because every start of Vitest paid for that load and most delete nothing; the hook of `tools/kpi/test/kpi.test.ts` that starts a nested Vitest went from 7.7 s to 3.1 s alone and from 12.5 s to 5.2 s beside the suites (medians of three), under its limit of 10 s.

HUMAN_TODO: On each hosted database, as the owner role: `grant set on parameter session_replication_role to erp_migrator;` Check Neon's documentation that its owner role may grant it; if it may not, ask Neon support, because moves need it.
HUMAN_TODO: On each hosted database, as the owner role: `grant pg_read_all_stats to erp_migrator;` Check that the host's owner role may grant it; without it a move does not see how busy the other tenants are.

Deviations: none.

Skipped: none.

Existing code (rule 14): not searched; the step is specific to this platform.

Findings:

- The full verify takes 1926 s on this machine, over the 1,000 s that `docs/HOWTO.md` names. It was so before this
  repair too (1843 s and 1950 s in the first attempt). This step does not address it.
- Stopping the background suites after each measurement left scratch databases of other tests
  (`erp_t02b_default_*`, `erp_backup_restore_*`). I dropped them; none is left, no `vitest` process either
  (`ps -ef | grep -c "[v]itest"` prints 0).
