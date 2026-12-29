# TVSP2S05e · Review

Two problems found, both in the clean-up of old rows, both repaired. No frozen contract file was changed by the step or by this review.

## Problems and changes

1. **Medium: the clean-up could delete rows a running test had just written.** `deleteOldTestRows` judged a member or an invitation without a tenant by its own `created_at` only. `packages/db/test/auth-functions-org.test.ts` writes such rows dated back by 1, 23 and 25 hours, in an organization it has just made and that has no tenant. The setup of a second vitest process beside it could delete them before the test read them. I found this by reading; I did not see it happen in a run.
   - Repair in `tools/db/prune-test-tenants.mjs`: a member or an invitation goes only when its organization is older than the cutoff too.
   - New test in `tools/db/prune-test-tenants.test.ts`: "leaves the members and invitations another run dated back in an organization it just made". It fails without the organization's age in the conditions and passes with it.
2. **Low: organizations with a subscription were never removed.** In the split databases 41 of the 42 old organizations without a tenant stayed because of their `auth.subscription` rows, which nothing deleted, and the report did not list the table as left alone.
   - Repair: subscriptions of an old organization without a tenant go before the organization. The table has no time of its own, so the organization's age counts.
   - The planted rows of the tests now include a subscription: an old one goes; a young one, one of a living tenant and one of a closed tenant stay.
   - After the next split run one such old organization was left.

`docs/DECISIONS.md` has one new line for both.

## Checked, no change needed

- **Every other new delete**, read with its condition and its foreign keys. The tests cover a young row, a living tenant, an account in use and URLs that are not local. The new connections take their URLs from the environment the guard has checked.
- **Guard and locks**: `assertLocalTestDatabases` and `TEST_LOCKS` are unchanged. The setup takes the delete lock twice in a row without waiting; I tried release and take 400 times and the second never missed it.
- **What is left in the split tenant databases**: every table with a `tenant_id` counted against `platform.tenants`. Only 112 rows had no tenant (`feed.ticks` 100, `jobs.due` 6, `tenant.storage_state` 6). `feed_part.change_log_*`, which the brief names and the step report does not mention, had none: the tenant deletion covers it.
- **Split cases**: "nothing written twice" keeps all its assertions. Tenant A is on `main` and B on `b`, each read on its own database. The command's test runs on every tenant database and now also checks a neighbour tenant. The fault was in the tests, not in the command.
- **Pools**: `closeTenantPool` closes one pool of the test process. Every look still opens and reads ten connections. `packages/db/src/tenant-db.ts` is unchanged.
- **`among`** can only narrow a deletion, accepts only ids, and the setup does not use it.

## Commands run on the final code

- `pnpm verify`: exit 0, 57,593 passed, 48 skipped. The test phase took 1,295 s, above the 1,000 s limit of the track. It was one run on this machine, and I did not look for the cause; the setup in it took 4.9 s.
- `step-files.mjs TVSP2S05e` with the plan's six files: 14 files, 183 tests, 0 skipped, in ordinary mode (34.3 s) and with `--split` (51.2 s).
- `guards`, `loosening` (flags 0 -> 0) and `scripts`: ok. `sensitive-k`: K1 and K2 at target.
- `clean-db` last: `erp_test` rebuilt, 0 tenants. No vitest or tsx process was left running.
- Not run: the whole split suite, which the brief leaves to the gate. The connection peaks in the step report are the builder's readings; I did not repeat them.
