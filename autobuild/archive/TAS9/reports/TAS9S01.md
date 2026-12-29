STATUS: DONE

Verify: exit 0 in 1824 s

The table `tenant.assistant_files` (migration 4630) and the feature key `assistant.files` exist; nothing uses them yet.

## Done when

1. `pnpm db:migrate` and `pnpm db:migrate --target test` twice each; `pnpm check:migrations`.
   - First run: `migrate: applied tenant/4630_assistant_files.sql to erp_dev`, and the same `to erp_test`; `ok, 1 file(s) applied`, exit 0 each.
   - Second run: `migrate: ok, 0 file(s) applied`, exit 0 each.
   - `migrations ok: 147 migration files`.
2. `pnpm test packages/db/test/assistant-files-table.test.ts packages/db/test/tenant-tables.test.ts packages/api-contract/test/contract.test.ts`: `Test Files 3 passed (3)`, `Tests 48 passed (48)`.
3. `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/sql-isolation.test.ts packages/db/test/contract/rls-catalog.test.ts`: `Test Files 3 passed (3)`, `Tests 32 passed (32)`. `git status` shows no change under `packages/*/test/contract` or `docs/contracts`.
4. `pnpm kpi:k1 --gate` (background): exit 0, `K1: 0 leaks (2514 cases, 0 failed; tenant tables covered 97 of 97; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49)`. It updated `autobuild/kpi.json`; it wrote nothing to `docs/KPI_LOG.md`.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`, exit 0 each.
6. Full `pnpm verify` on the final files, log `.tmp/tas9/verify-TAS9S01.log`: `VERIFY-END exit 0 in 1824 s`; `Test Files 1576 passed | 26 skipped (1602)`, `Tests 62276 passed | 48 skipped (62324)`. No code was edited after it.
   It took longer than the brief's 20 to 25 minutes and the 1,000 s limit; the brief says that is no failure of this step. The cause was not looked into.

## Notes for the reviewer

- Every check has a name; the new test asserts for each bad value which constraint refused it, and that the value at the limit is accepted.
- `pages`, `sha256`, `lines` and `code` are nullable, so their checks pass on null.
- Counted before editing: 38 `keep` entries (36 without the feed tables), now 39 and 37.
- `tools/test/count-baseline.json` still holds older titles of the count cases, as already recorded in `docs/DECISIONS.md` for earlier tracks; it was not touched.

Deviations: none.

Skipped: none (no live check in this step).

Existing code (rule 14): no search; platform-specific table and key.

UI deferred: none.
