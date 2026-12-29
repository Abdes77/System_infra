STATUS: DONE

Verify: exit 0 in 1517.1 s

K1: 297 s (the cases this step added: 6, together 0.20 s)

This is attempt 2. Attempt 1 was blocked only by the old 235 s ceiling on the whole K1 run. I read its work against the corrected brief, found nothing to repair, and changed no code. Every command below was run again in this attempt.

## Done when

- **Migrations.** `pnpm db:migrate` twice, then `pnpm db:migrate --target test` twice: exit 0, each `migrate: ok, 0 file(s) applied`. Both files had already been applied in attempt 1, so this attempt shows only that a repeat is safe; it did not apply them to an empty database.
- **Tests.** `pnpm test packages/db/test/assistant-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/security packages/api-contract/test/contract.test.ts`: exit 0, `Test Files 9 passed (9)`, `Tests 123 passed (123)`.
- **Contract tests.** `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts`: exit 0, `Test Files 2 passed (2)`, `Tests 1037 passed (1037)`. `git diff` on `packages/db/test/contract` and `docs/contracts` is empty.
- **K1.** `pnpm kpi:k1 --gate`: exit 0 in 296.8 s, `K1: 0 leaks (2516 cases, 0 failed; tenant tables covered 97 of 97; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49)`. Before the step it was 2510 cases and 96 tables. The six added cases, from the JSON report of this same run (`.tmp/k1-report-a2.json`): `assistant_mode` 53 ms, `assistant_switch` 60 ms, `assistant_settings` 23, 14, 16 and 31 ms. Limit: 10 s. Two existing cases of `client-functions.test.ts` also got one more check each; their time is not in the 0.20 s.
- **K4** is left to the gate, as the brief says.
- **The three phases.** `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0 each.
- **Full `pnpm verify`.** Exit 0, `Test Files 1577 passed | 26 skipped (1603)`, `Tests 62297 passed | 48 skipped (62345)`. Log: `.tmp/verify-TAS8S02.log`.

## Earlier full runs on the same code

Three full runs were made on this code: the first failed, the next two passed.

- Run 1 (attempt 1): exit 1 after 2030 s, log `.tmp/verify-TAS8S02-run1.log`. Three time limits were passed: `tools/kpi/test/kpi.test.ts` (a 10 s hook), `tools/db/prune-test-tenants.test.ts` (120 s) and `packages/server/test/request-path/request-path.test.ts` (5 s, "a locked tenant answers 402 on every procedure").
- Run 2 (attempt 1): exit 0 in 1780.2 s, log `.tmp/verify-TAS8S02-attempt1.log`.
- Run 3 (this attempt): exit 0 in 1517.1 s.

No source file changed between them. All three failures were timeouts and none was a wrong result; I take a loaded machine to be the cause, but did not prove it. **They can time out again.** The tests and their limits are as they were.

## What was built

- `packages/db/migrations/tenant/4600_assistant_settings.sql` and `packages/db/migrations/platform/4601_assistant_switch.sql` (table, its one row, privileges, `platform_api.assistant_mode()`).
- Features `assistant.core` and `assistant.autosave`, in no plan.
- The Drizzle tables, `assistant_mode()` in the contract and in `platformApi`, the restore kind `keep`, the row factory, the grants in `client-role.extras.json`, the isolation entries, the `CF-8` sentence in the threat model, and the counts and key list in the existing tests.
- `packages/db/test/assistant-tables.test.ts` (new): the cases the brief lists, plus the shape of the primary key, row security, and who may run the function. Every change to the shared switch row is rolled back.

Reused: `tenant_fn.protect`, the shape of `design_settings` and `design_default`, the generated isolation cases, and the test helpers `inTenant`, `countOrCode`, `insertSql`, `withConn`, `tenantDatabases`. No search for outside code: the step is platform-specific (rule 14).

Deviations:

- `packages/server/src/testing.ts` changed too, which the brief does not name. Its test plan takes every feature key that is not left out, so without this every test workspace would have had the assistant without a grant. Recorded in `docs/DECISIONS.md`.
- The `assistant_mode()` test opens a session as the local superuser and becomes `erp_client` for the call alone. No product role can both change the switch and act as `erp_client` in one transaction that is rolled back.

Skipped: none.
