# Review of TWS1S02

No code was changed. One problem found that this step cannot safely repair (1), one small one left as it is (2). Changed: one line at the end of `docs/DECISIONS.md`.

## Found

1. **Medium, open: staff can plant a yes past the triggers.** `tenant_fn.restore_swap` (3810) is `security definer`, so `current_user` is `erp_migrator` when it writes, and the triggers let it through. `erp_admin` may call it and it accepts every `site_*` table.
   - Tried as `erp_admin`: a `yes` staged with `restore_stage_put`, loaded with `restore_swap`, then the pointer set. The site went `live` with a yes nobody gave. By reading the function: it would also delete a withdrawal or a flag.
   - The app's role `erp_client` may not call these functions. The restore engine itself never passes tables of kind `keep`. So it takes somebody who holds the staff role in the database.
   - The builder's report does not name it: it looked only at functions `erp_client` may call.
   - Not repaired here. It is the known gap of `autobuild/FINDINGS.md` (23 December, TS10B), which TS10B step 08 closes with a new version of the function in 3302. A new version in 4509 would run after 3302 and undo that one. A check of `session_user` in the triggers would go against the brief ("lets `erp_migrator` through before anything else") and would not stop the deletions, because `purge_tenant` needs them.
2. **Low, left: a refusal without its word.** A hand-written `delete` of a version that changes `app.tenant_id` in its own `where` hides the approvals and flags from the trigger. The foreign key still refuses it, with 23503 instead of 42501 `SITE_ROW_FIXED`. Nothing is lost and no server code does this.

## For the chain session

- **TS10B step 08**: `restore_swap` should also refuse `sites`, `site_versions`, `site_approvals` and `site_flags`. `packages/server/test/isolation/tenant-restore.test.ts` (`swapSets`, `neverRewound`) swaps every table the function accepts, so its list changes with it.
- **TWS1S12** should try item 1 again after that merge.

## Checked

- Read: the brief, all seven migrations, the schema, the registry, the row factories, both new test files, the changed export test.
- Tried by hand as `erp_client`, all refused: the pointer by `merge` after a withdrawal; a yes and its withdrawal in one insert, then the pointer; the pointer, the end of a stop, a changed approval and a deleted site with the tenant context changed inside the statement; the pointer with `row_security = off`. `copy` into the table is refused by PostgreSQL.
- Roles and rights in the test database: no `erp_*` role is a member of another or bypasses row security; the app roles have no `truncate`, no `create` and no temporary tables; all seven tables have forced row security.
- Functions that run as their owner and that `erp_client` may call in the tenant database: `feed.expire()` and `hosting.enter()`. Both bodies read: neither writes these tables.
- Locks and order by reading: each trigger reads after its lock with a new snapshot; approvals and flags stand in one strict order of `at`. The builder's deviations (`for no key update`, `skip locked`, read committed only) are right.
- `export-delete.test.ts` outside "Owns" is needed and loosens nothing. No file was copied from elsewhere, no frozen contract file changed.

## Commands run in this review

- The files of "Done when" 1 to 3 in one run: 28 files, 1,874 tests passed.
- The files of "Done when" 4: 19 files, 610 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, after the line in `docs/DECISIONS.md`.
- No full `pnpm verify`: nothing outside `autobuild/` and `docs/` changed. The builder's log `.tmp/verify-TWS1S02.out` ends with `VERIFY EXIT 0`, and no code file is newer than that run.
