# Review of TS6DS03a

Verify: exit 0
Verify time: 1760 s

One full `pnpm verify` after the last change: 1501 test files and 57626 tests passed, 26 files and 48 tests skipped.
Before it, `pnpm test packages/db/test/copy packages/db/test/write-path/exports.test.ts tools/db/prune-load.test.ts
tools/db/prune-test-tenants.test.ts tools/db/global-setup.test.ts tools/kpi/test/kpi.test.ts`: 8 files, 137 tests
passed. `pnpm db:setup` twice, then `node tools/db/ensure.mjs`: `db ok`, exit 0.

## Problems found and fixed

Each new test was run before its fix and failed.

1. **Medium: a nested call got past the guard of the lane** (`packages/db/src/copy/session.ts`). The guard knew the
   lane, not the runner `fn` is given. `readTenant(tx, …)` or `writeTenant(tx, …)` inside `fn` was therefore let
   through: it sent `begin` into the open transaction, changed its tenant and committed it half way. The outer call
   then failed, but its first rows stayed written, against "roll back on any throw". The runner is now refused like
   its lane while the transaction is open. Test: "a call on the runner of an open transaction: it would commit that
   one half way" (`session.test.ts`).
2. **Low: the preflight could leave out tables of the target without a word** (`packages/db/src/copy/preflight.ts`).
   Tables the role cannot read are left out when a refusal names that role already. A target role without
   `pg_read_all_stats` counted as named, but `stats_refused` is about the source only. So `target_not_empty` could be
   missing with no other refusal in its place. It needs a migrator that also lacks `select` on a table, so it is
   unlikely. Such a read on the target now fails with its own error. Test: "target_not_empty: a target role that only
   lacks the statistics leaves no table out" (`preflight.test.ts`, with a stand-in lane, since no test may change a
   role).

## Checked, no change needed

- `session.ts`: the tenant is set right after `begin`, before any other statement; replica mode only in `writeTenant`;
  every setting is local to the transaction; the tenant id is a parameter; every failure ends in a rollback and the
  first error comes out. The gap at the `commit` on a driver that reconnects stays with TS6DS07a, as the brief says.
- `preflight.ts`: the 11 codes against the table of the brief; the text of `replica_refused` is that of part 30
  section 8; messages hold names, versions, types and database ids, no value of a row; identifiers are quoted, values
  are parameters.
- `setup.mjs`, `ensure.mjs`: both grants, checked in `ensure.mjs` only after the role is known to exist.
- The repair: the load comes after the guard, under the lock, once, at the first group that is not empty. The tenants,
  their order, the cutoffs, counts and messages are as before, and the time limit still leaves out the load. I did
  not measure the hook again; my changes do not touch its path.
- `git diff` of the protected files, and of those I listed from the files unmerged tracks change, is empty. No frozen
  contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## For TS6DS07a

`databaseRefusals` throws, and gives no refusal, on a database without `meta.schema_migrations`, `storage.defaults`,
`lifecycle.settings`, `tenant.storage_state` or the two working tables, for example one never migrated. The caller
should say so itself.
