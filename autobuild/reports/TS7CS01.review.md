No changes needed.

Checked:

- **SQL against design part 31, section 3.2:** compared by `diff`; the only difference is the one line the brief adds (`revoke insert, update, delete, truncate on platform.database_standbys from erp_admin`). The header holds every point the brief asks for.
- **Privileges, read from the catalog of `erp_dev`, `erp_test` and `erp_rehearsal`:** `erp_admin` holds `SELECT` on `platform.database_standbys` and nothing on `platform.standby_credentials`; `erp_client`, `erp_dispatch` and `PUBLIC` hold nothing on either. None of the four `erp_*` roles is a superuser or a member of another role, so nothing is inherited.
- **Tests:** each case of the brief is there. The refused writes are valid SQL, so only a missing privilege can refuse them; table and column grants are checked as well as the behaviour. The rows of the test are removed (both tables are empty in `erp_test` after the run), and the `'platform'` case is rolled back.
- **Later steps:** the briefs TS7CS03, TS7CS04, TS7CS05a and TS7CS07 use columns, states and roles that these tables and their checks accept (the longest role, `replicator`, fits `^[a-z]{2,16}$`).
- **Scope:** only the owned files, `docs/KPI_LOG.md` (the gate's K4 row) and files under `autobuild/`. No frozen contract file changed, no file copied, no secret (the sealed values of the test are plain dummies).

Run by the reviewer:

- `node autobuild/steps/ts7c-checks.mjs early`: ok
- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/platform/database-standbys.test.ts:10`: ok, 12 tests passed, none skipped
- `pnpm db:migrate`: ok, 0 files applied

The full `pnpm verify` was not repeated, because no file changed (TS7C-common.md, "Reviewers"); the builder's log `.tmp/ts7c-verify.log` ends with `verify: ok in 1579.3 s` and exit 0, as its report says.
