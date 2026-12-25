# Review of the merge of `main` (fccd63fb6) into `claude/final-build-tads-e`

Merge commit `bd5251e27` (parents `b302a2a51`, ours, and `fccd63fb6`, `main`; base `5048d9d74`). Read at `HEAD`
`6dc33890a`, which differs from the merge commit only under `autobuild/` (the plan and the briefs). The reviewer did not
make the merge and did not see it being made.

Review model: Fable 5.2 (`claude-fable-5-2`)

## Verdict: accepted

No fault of the join was found, so nothing was repaired and the working tree is unchanged (`git status --short`: 0 lines).
No changes needed. No frozen contract file differs from `main` (0 of `packages/*/test/contract/**`, `docs/contracts/**`),
and our side had changed none.

## The five questions

1. **The lock of the deletion: true on every path.** The four deletes (`ads_due`, `ads_exposure`, `ads_failures`,
   `ads_routes`) stand in one place only, `packages/server-admin/src/lifecycle/delete.ts` lines 215 to 220, inside
   `deleteTenant`. A search of all `.ts`, `.mjs` and `.sql` outside tests finds no other delete of these tables and no
   other delete of a row of `platform.tenants` in product code (`tools/kpi`, `tools/perf` and one browser test delete their
   own made-up tenants). `deleteTenant` has three callers: the runner's phase `platform` (line 738),
   `tools/db/prune-test-tenants.mjs` and `tools/rehearse/restore.mjs`; all go through the same transaction.
   - Same row, same strength: `lockTenant(tx, tenantId)` (line 176) runs
     `select status from platform.tenants where id = $1 for update` (`tenant-lock.ts` lines 25 to 35, the default
     strength `update`). Ours was `select 1 from platform.tenants where id = $1 for update`. `for update` is needed: it is
     the only strength that holds off `ads_failure_note` (`for key share`, 4117 line 235) and the foreign key of a new
     row; `ads_route_put` takes `for no key update` (4119 line 111).
   - Same transaction, and earlier than before: it is the first statement of `authDb('admin').transaction` (line 173),
     before every delete. The transaction is read committed (no level is set anywhere in `packages/db/src`), so each
     delete sees what was committed before it.
   - No delete relies on an earlier read: each is `where tenant_id = $1`.
   - Written during or after: all four tables have a foreign key to `platform.tenants` without a cascade (4115 line 20,
     4117 lines 72 and 89, 4119 line 43). A new row needs the tenant `for key share`, waits for the deletion and then
     fails; a change of a row that is there either commits first and is deleted, or waits and finds no row. After the
     commit no row can name the tenant. A due row can still be put for a closed tenant while the earlier phases run
     (by design, 4115 line 65); the phase `platform` deletes it. Exposure, budget, failure and route functions refuse a
     tenant that is not active.
   - Proof by change: with line 176 taken out, 14 of our cases in
     `packages/server-admin/test/export-delete/export-delete.test.ts` (lines 1345 to 1640) are red; with it, 69 of 69 pass.
     The file was put back and equals the commit.
   - Lock order: the deletion still takes the tenant, then rows, never `ads_platforms`. The lock is now held from the
     first statement on; a ring that this could close (a caller that changes an `ads_` row and then needs the tenant in
     the same transaction) was possible with our own lock too, and no such caller exists.
2. **Nothing lost, doubled or put into a weaker class.** Counts by script are in the table below.
3. **No test, check, limit or timeout weakened.** Every file outside the 29 joined ones is byte-equal to one parent.
   In the joined files no line of either side is missing or doubled, except the deviations listed below. Against
   `main`, the merge adds no `.skip`, `.only`, `.todo`, `skipIf` or `runIf` to any test file. `vitest.config.ts`:
   `ALONE_FILES` 6 (4 of `main`, 2 of ours), the four limit lines unchanged. `.dependency-cruiser.cjs`,
   `tools/verify.mjs`, `tools/checks/run.mjs`, `tools/kpi/k1-selftest.mjs`, `biome.json`, `turbo.json`,
   `tsconfig.base.json`, `.github/workflows/ci.yml`, `playwright.config.ts`: unchanged by ours, equal to `main`.
4. **One `AdsPlatformKey`.** Defined once, `packages/db/src/ads-lists.ts` line 34, the same six keys as `main`'s.
   `contract.ts` line 970 exports it again, so it is still reachable from `contract.ts` and, through `export *` of
   `index.ts` line 39, from `@erp/db`, where `main`'s code takes it (`server-admin/src/fleet/ads-rules.ts`, the tests
   `ads-managers` and `ads-pace`). Schema files against the migrated test database: the 23 advertising tables
   (11 platform, 12 tenant), 281 columns, 0 differences in name, type, null rule or default; no table is defined twice.
   Migrations as they are: platform 4100, 4101 (`main`), 4115, 4117, 4119 (ours); tenant 4110 to 4114; 4116 and 4118 are
   kept for later steps. 207 files, no number twice in a folder, no object created by two files, and every migration
   of both parents is byte-equal in the merge.
5. **`ads_accounts` in `uses.ts` (line 427): the right meaning, and no hole today.** `tableUse` counts the rows of the
   tenant that name the connection, whatever their status, which is `main`'s rule for a table with a `connection_id`
   and is what `main`'s test U-16 asks for (it is red without the line). Not a hole today, for three reasons:
   `connectionUses` has no caller in product code (it is only exported, `connectors/index.ts` line 133, and `main`'s
   test U-18 states that `connections.remove` still removes a connection in use); the only insert into `ads_accounts`
   is `accounts/managed.ts` line 109, which refuses a connection id (line 51), so no row names a connection; and a send
   over a removed connection ends `sign_in_again` and sends nothing (`transport/connected.ts` lines 205 and 206). It
   becomes a question with TADSS11b: see finding 1.

## Findings

No finding is a fault of the join. None was repaired.

| No | Severity | Where | What | For |
| --- | --- | --- | --- | --- |
| 1 | low | `packages/server/src/connectors/uses.ts` 427; `packages/db/migrations/tenant/4110_ads_accounts.sql` 107, 147 | A closed connected account keeps its `connection_id` (the check allows null only once closed, it does not ask for it) and its row is never deleted. Once `connections.remove` refuses a connection in use, such an account holds its connection for good. Closing must clear `connection_id`, or the count must leave closed accounts out. | TADSS11b |
| 2 | low | `docs/ARCHITECTURE.md` 11586 | Our line says the deletion calls `tenant_fn.purge_tenant` in one go. With `main`'s runner the rows go first table by table, each batch its own transaction (`lifecycle/delete.ts` 695 to 724, `tenant_fn.purge_order`), `ads_accounts` first of ours, and the one-call purge runs last. A run still under way can now see the accounts gone while limits and journal stand. That fails closed (no account, nothing to send), but the line and the readers' assumption should be checked. | TADSS01 |
| 3 | low | `packages/server-admin/test/trials/lock-order.test.ts` 104 to 155 | `main`'s proof that a waiting deletion holds no other row reads every platform table with a `tenant_id`, but gives the tenant rows only in `main`'s tables. For our four tables the proof is our own cases (question 1). Rows of ours could be added there. | TADSS05d |
| 4 | low | `packages/server/src/advertising/wire.ts` 1 to 86; `transport/wire-types.ts` | The same types twice in one package, word for word (types only). One should import the other. | TADSS01 |
| 5 | info | `autobuild/steps/TADS-contract.md` 144, `TADSS01.md` 34 | Briefs still name `procedures/delete.ts` for the deletes; they stand in `lifecycle/delete.ts`. The plan is the orchestrator's. | orchestrator |
| 6 | info, in `main` | `packages/db/src/schema/platform.ts`, `tenant.ts` | Outside advertising the schema files lag the database: 48 tables without an entry and 26 columns (`handoffs`, `plans`, `signups`, `tenant_billing`, `tenant_domains`, `tenant_overrides`). All of it is `main`'s own state, none from the join. | chain session |

## Compared by script

Each set was read from the four versions (base, ours, `main`, merge); "missing" and "extra" are against ours plus
`main`, less what either removed.

| Set | Ours | `main` | Merge | Missing | Extra | Doubled |
| --- | --- | --- | --- | --- | --- | --- |
| Tenant tables of the restore manifest, with class (evaluated) | 108 | 130 | 142 | 0 | 0 | 0 |
| of them by class in the merge: 56 restore, 76 keep, 2 counter, 3 guard, 5 transient; no class changed against either parent; our 12 are all `keep` | | | | | | |
| Platform tables outside a restore, with treatment (`restore/outside.ts`) | 38 | 46 | 50 | 0 | 0 | 0 |
| Grants of the client role (`client-role.extras.json`) | 168 | 208 | 234 | 0 | 0 | 0 |
| Definer functions of the surface with their class (`client-functions.test.ts`) | 147 | 162 | 176 | 0 | 0 | 0 |
| Isolation inputs (`isolation-inputs/platform-api.ts`) | 148 | 163 | 177 | 0 | 0 | 1, `plans_public`, in both parents |
| Platform tables of the isolation fingerprint (`world.ts`) | 22 | 25 | 29 | 0 | 0 | 0 |
| Methods of `PlatformApi` and their implementations | 94 / 95 | 109 / 110 | 123 / 124 | 0 | 0 | 0 |
| Platform error codes | 30 | 37 | 42 | 0 | 0 | 0 |
| Tables of the schema files, platform / tenant | 34 / 91 | 45 / 110 | 51 / 122 | 0 | 0 | 0 |
| Row makers (`tenant-rows.ts`) | 109 | 131 | 143 | 0 | 0 | 0 |
| `ALONE_FILES` | 5 | 4 | 6 | 0 | 0 | 0 |
| Variables of `.env.example` | 172 | 241 | 242 | 0 | 0 | 1, `ERP_LIVE`, in both parents |
| Scripts of `package.json` | 121 | 148 | 149 | 0 | 0 | 0 |
| Migrations and online steps, byte-equal to their parent | 154 + 10 | 199 + 10 | 207 + 10 | 0 | 0 | 0 |

Jobs, procedures, feature keys, staff permissions and alarm codes: our side adds none (searched in the diff of our
`src` files), and their files equal `main`'s; `ads_alarms` knows the one code `wrong_account` in the migration, the
schema file and `AdsAlarmCode`.

Whole tree: 16,935 files in the merge; none of `main`'s is missing; of ours only files that `main` deleted and we had
not changed are missing. 29 files differ from both parents (the 25 conflicted less the two taken from `main`, plus six
that git joined alone). Three files differ from `main` without being ours: the report, `lifecycle/delete.ts` and
`connectors/uses.ts`, as the report says. Five files we had changed equal `main`'s: `procedures/delete.ts`, whose only
lines of ours (the lock and the four deletes) went to `lifecycle/delete.ts`, and four others (`isolation-inputs/types.ts`,
`definer-temp-types.test.ts`, `tools/kpi/test/kpi.test.ts`, `sample.vitest.config.mjs`) in which every line we had added
is there, but for one comment.

Line by line (base, ours, `main`, merge as multisets) over the 29 files and the two above: 62 deviations, all meant:
the one `AdsPlatformKey` and the end of the error code union (6), a comma in the grants file (4), the counts of
`tenant-tables.test.ts` (16), the rule of `base-tables.test.ts` (8), one import line (4), `bigint` added by both and
kept once (1), our deletes (11), the registration (1), the K1 reading (4), the new lines of `DECISIONS.md`,
`FINDINGS.md` and `FABLE_OWED.md` (7). Against `main` the shared documents only gained lines (0 removed).

## Commands

| Command | Exit | Result | Seconds |
| --- | --- | --- | --- |
| `vitest run packages/server-admin/test/export-delete/export-delete.test.ts` | 0 | 69 passed | 35 |
| the same with `-t advertising`, line 176 of `lifecycle/delete.ts` taken out for the run | 1 | 14 failed, 38 passed, 17 not selected; file put back | 30 |
| `ERP_CONTRACT=1 vitest run` on `tenant-tables`, `tenant/base-tables`, `contract/client-role`, `ads-due`, `ads-accounts-tables`, `ads-changes-tables`, `ads-objects-tables`, `ads-managers`, `ads-pace` (`packages/db`), `restore/outside`, `lifecycle/delete` (`server-admin`), `connectors/uses` (`server`) | 0 | 12 files, 539 passed | 40 |
| `ERP_CONTRACT=1 vitest run` on `isolation/client-functions`, `definer-temp-types`, `platform-api`, `connection-uses` (`packages/server`) | 0 | 4 files, 787 passed | 53 |
| `vitest run` on `server-admin/test/trials/lock-order`, `server-admin/test/advertising`, `server/test/advertising/locks`, `accounts/routes`, `limits/funds` | 0 | 5 files, 90 passed | 30 |
| `vitest run` on `jobs/test/schedules-due`, `schedules`, `tools/test/ads-platform-switch`, `packages/db/test/restore` | 0 | 5 files, 117 passed, 1 skipped (`main`'s `skipIf(!split)`) | 24 |
| `pnpm --filter @erp/db --filter @erp/server --filter @erp/server-admin typecheck` | 0 | | 15 |
| `node tools/verify.mjs --only check` | 0 | 41 checks, 217 fixtures | 86 |
| `node tools/verify.mjs --only lint` | 0 | | 15 |
| `node tools/checks/migrations.mjs` | 0 | 207 files | 1 |
| `node tools/checks/frozen.mjs` | 0 | 54 files match | 1 |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 files match and are reviewed (the checkout is no longer shallow, the merge is committed) | 2 |
| schema files against the database (own script, `drizzle` table configuration against `information_schema`) | 0 | advertising: 23 tables, 281 columns, 0 differences | 5 |

All test runs with `--maxWorkers=2`.

Not run: the full `pnpm verify` and the browser suites (as ordered); `pnpm kpi:k1 --gate` (six minutes; the report's
reading stands unchecked, the lists behind it were compared above and its four isolation files were run);
`packages/db/test/ads-platform-state.test.ts` and `ads-routes.test.ts` (each opens fifty connections, and another agent
uses this database server; both are ours, unchanged by the join).
