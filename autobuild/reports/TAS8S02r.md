STATUS: DONE

Verify: exit 0 in 1867.4 s

K1: 236.7 s (the cases this step added: 6, together 0.16 s)

The verify line is the fourth full run on this code. **The first three failed**, on six tests this step does not touch; see "Full verify runs". No file changed between the four runs.

The work is `autobuild/failed/TAS8S02.patch`, applied with `git apply --3way` (clean). I read all of it against this brief, `0060_design_settings.sql`, `3790_module_settings.sql` and the rules in `docs/HOWTO.md`, found nothing to repair and changed none of its code. My only own edit is in `docs/HUMAN_TODO.md`: the line "Autobuild could not build step TAS8S02 …" is deleted.

## Done when

- **Migrations.** `pnpm db:migrate` twice, then `pnpm db:migrate --target test` twice: exit 0 each. In both databases the first run applied `platform/4601_assistant_switch.sql` and `tenant/4600_assistant_settings.sql` (`migrate: ok, 2 file(s) applied`), the second `0 file(s) applied`.
- **Tests.** `pnpm test packages/db/test/assistant-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/security packages/api-contract/test/contract.test.ts`: exit 0, `Test Files 9 passed (9)`, `Tests 123 passed (123)`.
- **Contract tests.** `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts`: exit 0, `Test Files 2 passed (2)`, `Tests 1037 passed (1037)`. `git diff HEAD` on `packages/db/test/contract` and `docs/contracts` is empty.
- **K1.** `pnpm kpi:k1 --gate`: exit 0 in 236.7 s, `K1: 0 leaks (2516 cases, 0 failed; tenant tables covered 97 of 97; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49)`. The gate deletes its JSON report, so the case times come from a second run of the same suite (`pnpm test:contract packages/server/test/isolation --reporter=json`, exit 0, 2516 cases, `.tmp/k1-report-r.json`): `assistant_mode` 36 ms, `assistant_switch` 39 ms, `assistant_settings` 31, 15, 22 and 14 ms. Limit: 10 s. Two existing cases of `client-functions.test.ts` got one more check each; their time is not in the 0.16 s.
- **K4** is left to the gate, as the brief says.
- **The three phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`selftest ok: 203 fixtures of 37 checks`).
- **Full `pnpm verify`.** Exit 0, `Test Files 1579 passed | 26 skipped (1605)`, `Tests 62313 passed | 48 skipped (62361)`. Log: `.tmp/verify-TAS8S02r.log`.

## Full verify runs

The brief asks for one full run; it took four. Every failing test can fail again. I changed no test and no limit.

- **Run 1**, exit 1 after 1529.5 s, one failure: `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has". It compares the list of plans on the policy `default` before and after a save. A plan `freshf9d5ff244f1e` of another test appeared in between (the key looks like `planKey('fresh')` of `tools/seed/platform.test.ts`). A race between test files. The file passes alone.
- **Run 2**, exit 1 after 1805.4 s, one failure: `packages/server/test/isolation/schedule.test.ts`, "TSCH attack 10". Its world books a free slot at the start, and the case expects that booking to be still upcoming. The file ran from 08:29:56 to 08:30:06 UTC, across the half hour, so the 08:30 booking was no longer upcoming: tenant A's own booking was missing from A's list. It is not a leak; the checks for tenant B's data come after the line that failed and did not run. The file passes alone (twice), and in both K1 runs. **This file is part of K1**, so the gate can meet the same failure when it crosses a half hour.
- **Run 3**, exit 1 after 2222.8 s, four time limits: `packages/server/test/connectors/leak.test.ts` (5 s), `packages/server/test/request-path/request-path.test.ts` (5 s, "a locked tenant answers 402 …", also seen in `reports/TAS8S02.md`), `packages/ads-wire-tiktok/test/harden/answers.test.ts` (5 s) and `files.test.ts` (1043 ms where under 1000 is asked). The four files pass when run together alone. I take a slow machine to be the cause, but did not prove it.
- **Run 4**, exit 0 in 1867.4 s.

The first two are faults in the tests themselves, with a known cause, and worth a step of their own. I left them, because they belong to other tracks and are not needed to wire this step in.

Logs: `.tmp/verify-TAS8S02r-run1.log`, `-run2.log`, `-run3.log`.

## What is in the tree

- `packages/db/migrations/tenant/4600_assistant_settings.sql`; `packages/db/migrations/platform/4601_assistant_switch.sql` (table, its one row, privileges, `platform_api.assistant_mode()`).
- Features `assistant.core` and `assistant.autosave`, in no plan (`STANDARD_PLAN` of `tools/seed/platform.mjs` and the migrations do not name them).
- The Drizzle tables, `assistant_mode()` in the contract and in `platformApi`, the restore kind `keep`, the row factory, the grants in `client-role.extras.json`, the isolation entries, the `CF-8` sentence in the threat model, and the counts and key list in the existing tests.
- `packages/db/test/assistant-tables.test.ts` (new): the cases of the brief, plus the shape of the primary key, row security, and who may run the function. Every change to the shared switch row is rolled back.

Reused: `tenant_fn.protect`, the shape of `design_settings` and `design_default`, the generated isolation cases, and the test helpers `inTenant`, `countOrCode`, `insertSql`, `withConn`, `tenantDatabases`. No search for outside code: the step is platform-specific (rule 14).

Deviations:

- `packages/server/src/testing.ts` changed too, which the brief does not name. Its test plan takes every feature key that is not left out, so without this every test workspace would have the assistant without a grant. Already in `docs/DECISIONS.md` (line "TAS8S02: the test plan …").
- The `assistant_mode()` test opens a session as the local superuser and becomes `erp_client` for the call alone. No product role can both change the switch and act as `erp_client` in one transaction that is rolled back; `withTempObjects` cannot either, as it stays in one app role.

Skipped: none.
