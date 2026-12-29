# TS7AS04b review

One data-loss bug found and fixed; one silent limit found that the step had not recorded. No frozen contract file was changed.

Verify: exit 0 in 779 s

## Found

1. **High, fixed: the purge could silently lose an existing row on the standby.**
   - When a migration points an existing row at a parent it seeds, the purge first releases that row, then deletes the parent. The row was read without a lock. If the copy changed it between the read and the release, the release missed it.
   - With `on delete cascade`, the parent's delete then removed the row on the standby. Its later updates were skipped, and the run still ended with "in step".
   - Change: `releaseReferences` in `tools/standby/seeds.mjs` reads those rows `for update`.
   - Test: "keeps an existing row that the copy changes while its seeded parent is purged" in `migrate-seeds.slow.test.ts`. It failed before the change (the two sides never became equal) and passes now.
2. **Medium, recorded, not fixed: some new columns differ silently between the two sides.**
   - `add column … default now()`, `gen_random_uuid()` or an identity column on a published table that holds rows fills those rows on each side by itself. PostgreSQL does not replicate that. I tried the first two: the values differed and the run said "in step".
   - So the outcome "any later additive migration leaves the pair equal" does not hold for this form. The purge cannot repair it.
   - `docs/DECISIONS.md` now has the limit and the form that works, which I also tried: add the column without a default, `update` the rows, then set the default.
   - **For TS7AS13:** put this rule in the migration how-to or the runbook. Nothing warns an author today.
3. **Low, message fixed, limit recorded:** a migration that points existing rows at a seeded parent and sets that column `not null` in the same run stops before the primaries. The error was a bare constraint message; it now names both tables and the column. The way out is in `docs/DECISIONS.md` and I tried it: the next run ended with equal rows.
4. **Low, recorded by reasoning, not tried:** an app that changes a primary key during the purge's look-up loses that row on the standby. The check on tables without a key misses rows written in a subtransaction or in an `erp:no-transaction` file; no such table exists today.

`docs/DECISIONS.md` got four lines at its end; none was removed.

## Checked, no change needed

- **Which database is purged:** the look refuses anything but this pair's standby or a database of role `none` without a subscription. The purge checks role, pair and mark again under a row lock, and refuses a source that is not the primary.
- **Mark and boundary:** kept across failed runs, written in one transaction with the deletes, correct across a transaction id wraparound. The copy is never disabled.
- **The builder's deviations:** each is explained in `docs/DECISIONS.md` and consistent with the brief's intent.
- **Secrets:** every line goes through the cleaner; the mark holds file names only.
- **CI:** job `migrate`, the check, the six fixtures and the new one match the brief.
- **Scope:** no migration file changed, no `expect` line removed from `migrate.test.ts` or `no-leak.test.ts`. No duplicate implementation and no copied file.

## Runs after the changes

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test`: 19 files, 302 tests passed, 33 s wall time.
- Full `pnpm verify` after `prune-test-tenants.mjs --all`: 944 files, 33,817 tests passed. It includes the fast standby tests and `ci-workflow`.
- Afterwards `pgrep -fa '[.]tmp/standby/'` printed nothing and `.tmp/standby` was empty.
