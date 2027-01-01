STATUS: DONE

Verify: exit 0 in 2447 s

`pnpm verify` ran to its end twice on the same code; no file of the tree changed between the runs or after the second.

- First run (23 December 23:33 to 24 December 00:14 UTC): **exit 1**, 2 failed, 76,251 passed, 50 skipped.
  - `packages/db/test/registry/sealed-path.test.ts` case 5b: the run crossed midnight UTC, and the case found one more daily part to make than the migrations had made (`outbox_v2` for 7 February 2027).
  - `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff …": over its 120 s limit. The case deletes every closed test tenant of the local database. The likely cause, not proven, is the closed tenants left there by the many runs of this step (237 were closed at its first run). Alone, right after, it took 4.7 s.
  - Neither file is on the brief's list of files that go red now and then. Both passed alone (51 of 51) before the second run. No test, limit or check was changed for them.
- Second run (24 December 00:15 to 00:56 UTC): exit 0, 76,253 passed, 0 failed, 50 skipped. Log: `.tmp/verify-TWS1S02.out`.

After the restart of the container the commands below were run again, all green.

## Done when

1. `pnpm test packages/db/test/sites-yes.test.ts`: `Tests 41 passed (41)`.
   - 20 kinds of a pointer without a valid yes, each tried in 7 ways (update of the live pointer, update with going live, update of the previous pointer, insert with either pointer, two forms of `on conflict do update`), as `erp_client` and as `erp_admin`. Each answer is compared with 42501 and its word.
   - The stopped site, `staff_cleared`, leaving `stopped`, forged and planted times, the withdrawal of the live version, changed and deleted rows, what staff may and may not do.
   - Two at once: 50 rounds each for the pointer against a withdrawal, a flag and a stop, and for the deletion of a version against a yes; besides these the order of each pair forced once, with one transaction held open.
2. `pnpm test packages/db/test/sites-tables.test.ts`: `Tests 62 passed (62)`. Constraints, foreign keys, two tenants apart, and the purge of a tenant with a live, flagged site: no row of it left, every row of its neighbour unchanged.
3. `pnpm test packages/db/test/security packages/db/test/tenant-tables.test.ts packages/db/test/contract packages/db/test/tenant packages/db/test/restore packages/db/test/snapshot.test.ts`: `Test Files 26 passed`, `Tests 1771 passed (1771)`. `sql-isolation.test.ts` is unchanged. In `tenant-tables.test.ts` the counts changed (43 to 49 and 41 to 47 `keep`, three to four `transient`), with the name `site_previews` in the two pinned lists of transient tables, the counts in two titles, and one comment line.
4. `pnpm test packages/server/test/isolation/tables.test.ts packages/server/test/isolation/client-role.test.ts packages/server/test/isolation/tenant-restore.test.ts packages/server-admin/test/restore packages/server-admin/test/export-delete`: `Test Files 19 passed`, `Tests 610 passed (610)`.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`; `migrations ok: 178 migration files`.
6. `docs/DECISIONS.md` has the four lines of the brief and six more, each beginning `- TWS1S02: `.

Besides the brief:

- The new tests and `tenant-tables.test.ts` with two tenant databases (`ERP_TEST_ENV=split`): 215 passed.
- The triggers were broken on purpose in the local test database, 16 different ways one at a time (a tie allowed, no hash compared, a lock left out, the sent time kept, the isolation rule left out, and so on), and put back afterwards. Of the first 15, 14 were caught at once. `for update` in the approvals trigger was not: the test of two people saving at once was too weak. It was rewritten and now catches that, and the same change in the flags trigger (the 16th).
- The `security definer` functions `erp_client` may execute in the test database were searched for dynamic SQL and for the names of these tables. The hits were read by name only, not body by body: the `site_domain_*`, `site_host`, `site_switch`, `domain_request` and `portal_domain_request` functions and `provision_tenant` (platform side), and `feed.expire()`, the only one with dynamic SQL. The reviewer should confirm this.

Deviations:

- **The lock on the site is `for no key update`, not `for update`** (approvals and flags). It excludes the same writers, but not the key share that the foreign key of a version just saved holds. With `for update`, two people who each save a version and flag or approve it in one change end in a deadlock; a test shows it.
- **The version is taken `for key share skip locked`** when an approval or a flag is written: a version that is being deleted counts as gone (`SITE_NO_YES`). Waiting for it while holding the site deadlocks.
- **Only read committed.** A transaction with a stricter isolation level is refused: `SITE_NO_YES` for a pointer, an approval or a flag, `SITE_ROW_FIXED` for the deletion of a version. Its snapshot is older than the wait for the lock, so a flag or withdrawal committed meanwhile would not be seen. The brief does not name this way round the yes.
- **A flagged version cannot be deleted either** (`SITE_ROW_FIXED`); the foreign key would refuse it anyway, without a word.
- "No other row has either" is read as purpose and hash only with a `yes`, text only with a `feedback`; `user_id` may stand on every decision.
- Limits the brief does not give: `page_key` and `section_id` 1 to 100, `source_url` at most 2,000, `stopped_code` a code of at most 64, flag codes together at most 4,000 bytes, a version's document at most 1 MB as text.
- Outside "Owns": `packages/server-admin/test/export-delete/export-delete.test.ts` got `site_previews` in its list of tables an export must not hold. The export leaves out every `transient` table by itself; the test pins them by name and asserts that they are missing.

Skipped: none.

Used: `tenant_fn.protect` and `purge_tenant` (0090), the guard pattern of 0255, the row factories and helpers of `packages/db/test`, `held-conn.ts`, and the read-committed rule of `packages/server-admin/src/auth/managers.ts` as precedent. No search for outside code: this is tenant isolation and permissions of the platform (rule 14). No package added, no file copied.

For the chain session:

- **S07, words.** An update that moves a pointer of a stopped site gives `SITE_STOPPED`, for staff too, also in the change that ends the stop. One that only ends the stop or changes `stopped_code` gives `SITE_STAFF_ONLY` to everybody but `erp_admin`; `resumeSite` on a stopped site therefore meets `SITE_STAFF_ONLY`. A yes written as `erp_admin` gives `SITE_NO_YES`.
- **S07, entering a stop.** The database refuses leaving `stopped` to the app's role, not entering it: that only staff stop a site has to be kept in code.
- **S07, back.** The old live approval as the new `previous_approval_id` is checked like any other pointer: one flagged or withdrawn refuses the whole change. S07's brief already says to write null then.
- **S07, clean job.** One version with an approval or a flag refuses the whole `delete` statement, so the job has to leave both out in its `where`.
- **Nobody should take `for update` on a row of `site_versions`**: an approval or flag for it written at that moment is refused with `SITE_NO_YES`. Lock the site instead.
- **S05.** `site_outcomes.source_id` is a uuid; `page_key`, `section_id`, `version_id` and `consent` are required. Money comes as a number (`bigint`, mode `number`).
- Any track that adds a `transient` table also has to name it in `export-delete.test.ts`.
